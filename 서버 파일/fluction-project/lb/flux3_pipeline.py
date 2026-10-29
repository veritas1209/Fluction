"""FLUX3 two-stage execution; keep moderation and billing outside model nodes."""
import asyncio
import json
import os
import re
import time

import httpx

PUP = 'qwen3.5_9b_flux3_prompt_upsampler_int8_convrot.safetensors'
ENCODER = 'qwen3vl_4b_int8_convrot.safetensors'
VAE = 'flux2-vae.safetensors'


class PipelineModerationError(ValueError):
    """Machine-readable safe reason; never include captions or exception internals."""
    def __init__(self, code, details=None):
        details = details if isinstance(details, dict) else {}
        source = details.get('source')
        category = details.get('category')
        self.details = dict(code=code, stage='expanded',
            source=(source if source in ('term', 'ai', 'unknown') else 'unknown') if code == 'MODERATION_BLOCKED' else 'service',
            category=category if category in ('sexual','minors','violence','selfharm','hate','illicit','privacy','policy') else 'policy')
        super().__init__(json.dumps(self.details, separators=(',', ':')))


def engine_for(prompt):
    return 'flux3' if '__fluction_flux3__' in prompt else 'flux2'


def validate_payload(prompt, hydrated=False):
    if set(prompt) != {'__fluction_flux3__'}:
        raise ValueError('Unexpected FLUX3 payload fields')
    data = prompt['__fluction_flux3__']
    expected = {'version', 'prompt', 'width', 'height', 'seed', 'profile', 'steps',
                'reference', 'operation_id', 'user_id'}
    if not isinstance(data, dict) or set(data) != expected or type(data['version']) is not int or data['version'] != 1:
        raise ValueError('Invalid FLUX3 payload version or fields')
    if not isinstance(data['prompt'], str) or not 1 <= len(data['prompt'].strip()) <= 2000 or '\x00' in data['prompt']:
        raise ValueError('Invalid FLUX3 prompt')
    for key in ('width', 'height'):
        value = data[key]
        if type(value) is not int or not 256 <= value <= 4096 or value % 16:
            raise ValueError('Invalid FLUX3 dimensions')
    if type(data['seed']) is not int or not 0 <= data['seed'] <= 0x7fffffff:
        raise ValueError('Invalid FLUX3 seed')
    if type(data['steps']) is not int or not (
        (data['profile'] == 'turbo' and data['steps'] == 16)
        or (data['profile'] == 'base-dev' and 10 <= data['steps'] <= 40)
    ):
        raise ValueError('Invalid FLUX3 profile/steps')
    if not isinstance(data['operation_id'], str) or not re.fullmatch(r'[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}', data['operation_id']):
        raise ValueError('Invalid operation id')
    if not isinstance(data['user_id'], str) or not re.fullmatch(r'[a-f0-9]{24}', data['user_id']):
        raise ValueError('Invalid user id')
    reference = data['reference']
    if reference is not None:
        pattern = r'fluction/[a-f0-9]{32}-0\.png' if hydrated else r'__FLUCTION_ASSET_0__'
        if not isinstance(reference, str) or not re.fullmatch(pattern, reference):
            raise ValueError('Invalid FLUX3 reference image')
    return data


def node(kind, **inputs):
    return {'class_type': kind, 'inputs': inputs}


def build_upsampler(data, system_prompt):
    inputs = dict(clip=['1', 0], prompt=f"TARGET CANVAS: {data['width']}:{data['height']}\n{data['prompt']}",
        max_length=3584, sampling_mode='on', thinking=False, use_default_template=True,
        mtp='off', system_prompt=system_prompt)
    inputs.update({'sampling_mode.temperature': 1.0, 'sampling_mode.top_k': 1,
        'sampling_mode.top_p': 0.95, 'sampling_mode.min_p': 0.0,
        'sampling_mode.repetition_penalty': 1.05, 'sampling_mode.seed': data['seed'],
        'sampling_mode.presence_penalty': 0.0})
    graph = {'1': node('CLIPLoader', clip_name=PUP, type='flux3', device='default'),
             '2': node('TextGenerate', **inputs), '3': node('PreviewAny', source=['2', 0])}
    if data['reference']:
        graph['4'] = node('LoadImage', image=data['reference'])
        graph['2']['inputs']['image'] = ['4', 0]
    return graph


def build_image(data, caption, job_id):
    advanced = data['profile'] == 'base-dev'
    generator = 'flux3-image-klein-base-int8-convrot.safetensors' if advanced else 'flux3-image-klein-int8-convrot.safetensors'
    graph = {
        '1': node('UNETLoader', unet_name=generator, weight_dtype='default'),
        '2': node('CLIPLoader', clip_name=ENCODER, type='flux3', device='default'),
        '3': node('VAELoader', vae_name=VAE),
        '4': node('CLIPTextEncode', clip=['2', 0], text=caption),
        '5': node('CLIPTextEncode', clip=['2', 0], text='') if advanced else node('ConditioningZeroOut', conditioning=['4', 0]),
        '6': node('EmptyFlux2LatentImage', width=data['width'], height=data['height'], batch_size=1),
        '7': node('KSampler', model=['1', 0], positive=['4', 0], negative=['5', 0], latent_image=['6', 0],
                  seed=data['seed'], steps=data['steps'], cfg=3.5 if advanced else 1.0,
                  sampler_name='euler', scheduler='simple', denoise=1.0),
        '8': node('VAEDecode', samples=['7', 0], vae=['3', 0]),
        '9': node('SaveImage', images=['8', 0], filename_prefix='flux3_' + job_id),
    }
    if data['reference']:
        graph['10'] = node('LoadImage', image=data['reference'])
        graph['11'] = node('ReferenceMultiLatent', positive=['4', 0], negative=['5', 0], vae=['3', 0],
                           resolution='resize', **{'resolution.megapixels': 1.0, 'images.image0': ['10', 0]})
        graph['7']['inputs'].update(positive=['11', 0], negative=['11', 1])
    return graph


async def upsample(client, url, graph, job_id, timeout):
    response = await client.post(url + '/prompt', json={'prompt': graph, 'client_id': 'fluction-lb-' + job_id})
    response.raise_for_status()
    prompt_id = response.json().get('prompt_id')
    if not prompt_id:
        raise ValueError('Upsampler did not accept the job')
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        await asyncio.sleep(0.25)
        response = await client.get(url + '/history/' + prompt_id)
        response.raise_for_status()
        record = response.json().get(prompt_id)
        if record is None:
            continue
        if record.get('status', {}).get('status_str') == 'error':
            raise ValueError('FLUX3 upsampler failed')
        chunks = record.get('outputs', {}).get('3', {}).get('text')
        if not isinstance(chunks, list) or not all(isinstance(part, str) for part in chunks):
            raise ValueError('FLUX3 upsampler returned an invalid caption')
        caption = '\n'.join(chunks).strip()
        if not 10 <= len(caption) <= 20000:
            raise ValueError('FLUX3 expanded caption is empty or too long')
        return caption
    raise TimeoutError('FLUX3 upsampler timed out')


async def execute_pipeline(node, payload, job_id, system_prompts, image_executor, timeout):
    data = validate_payload(payload, hydrated=True)
    token = os.getenv('GENERATION_PIPELINE_TOKEN', '')
    review_url = os.getenv('GENERATION_PIPELINE_REVIEW_URL', '')
    if len(token) < 64 or not review_url.startswith(('https://', 'http://')):
        raise PipelineModerationError('MODERATION_UNAVAILABLE')
    start = time.monotonic()
    async with httpx.AsyncClient(timeout=httpx.Timeout(30, connect=5), follow_redirects=False) as client:
        caption = await upsample(client, node.url, build_upsampler(data,
            system_prompts['i2i' if data['reference'] else 't2i']), job_id, timeout)
        upsample_ms = round((time.monotonic() - start) * 1000)
        try:
            review = await client.post(review_url, json={'prompt': caption, 'operation_id': data['operation_id'],
                'user_id': data['user_id'], 'job_id': job_id}, headers={'X-Generation-Pipeline-Token': token})
        except httpx.HTTPError as error:
            raise PipelineModerationError('MODERATION_UNAVAILABLE') from error
        if review.status_code != 200:
            raise PipelineModerationError('MODERATION_UNAVAILABLE')
        try: verdict = review.json()
        except ValueError as error: raise PipelineModerationError('MODERATION_UNAVAILABLE') from error
        if not isinstance(verdict, dict): raise PipelineModerationError('MODERATION_UNAVAILABLE')
        if verdict.get('allowed') is not True:
            code = 'MODERATION_BLOCKED' if verdict.get('code') == 'MODERATION_BLOCKED' else 'MODERATION_UNAVAILABLE'
            raise PipelineModerationError(code, verdict.get('moderation'))
        review_ms = round((time.monotonic() - start) * 1000) - upsample_ms
    result = await image_executor(node, build_image(data, caption, job_id))
    result['engine'] = 'flux3'
    result['pipeline_timings_ms'] = {'upsample': upsample_ms, 'moderation': review_ms}
    return result

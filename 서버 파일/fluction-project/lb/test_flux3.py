import copy
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch, AsyncMock

from broker import MiniBroker
from flux3_pipeline import validate_payload, build_image, build_upsampler, execute_pipeline, PipelineModerationError


def payload(profile='turbo', reference=None):
    return {'__fluction_flux3__': dict(version=1, prompt='한글 간판', width=1280, height=720,
        seed=7, profile=profile, steps=16 if profile == 'turbo' else 28, reference=reference,
        operation_id='10000000-0000-4000-8000-000000000001', user_id='64b000000000000000000001')}


class PipelineTests(unittest.TestCase):
    def test_graphs_and_hydrated_reference(self):
        for profile in ('turbo', 'base-dev'):
            p = payload(profile, 'fluction/' + 'a' * 32 + '-0.png')
            data = validate_payload(p, hydrated=True)
            image = build_image(data, 'approved scene caption', 'b' * 32)
            self.assertEqual(image['7']['inputs']['steps'], data['steps'])
            self.assertEqual(image['7']['inputs']['positive'], ['11', 0])
            self.assertEqual(image['6']['inputs']['height'], 720)
            self.assertEqual(build_upsampler(data, 'system')['2']['inputs']['image'], ['4', 0])

    def test_untrusted_fields_rejected(self):
        for field, value in [('steps', 8), ('width', 1279), ('seed', True),
            ('reference', '../../secret.png'), ('user_id', 'root'), ('operation_id', 'x' * 36)]:
            p = payload(); p['__fluction_flux3__'][field] = value
            with self.assertRaises(ValueError): validate_payload(p)
        p = payload(); p['hidden'] = 'x'
        with self.assertRaises(ValueError): validate_payload(p)

    def test_mixed_queue_never_runs_on_wrong_engine(self):
        with tempfile.TemporaryDirectory() as root:
            broker = MiniBroker(Path(root) / 'broker.db')
            old = broker.enqueue({'7': {'inputs': {'steps': 8}}}, priority=0)
            new = broker.enqueue(payload(), priority=20)
            self.assertEqual(broker.claim('old-node', 'flux2').id, old.id)
            self.assertIsNone(broker.claim('old-node', 'flux2'))
            self.assertEqual(broker.claim('new-node', 'flux3').id, new.id)


class ModerationBoundaryTests(unittest.IsolatedAsyncioTestCase):
    async def test_missing_configuration_never_executes_image(self):
        execute = AsyncMock()
        with patch.dict(os.environ, {'GENERATION_PIPELINE_TOKEN': ''}):
            with self.assertRaises(PipelineModerationError) as caught:
                await execute_pipeline(None, payload(), 'b' * 32, {}, execute, 10)
            self.assertEqual(caught.exception.details['code'], 'MODERATION_UNAVAILABLE')
        execute.assert_not_called()

    async def test_deny_and_unavailable_never_execute_image(self):
        import httpx
        from types import SimpleNamespace
        for status, allowed in [(200, False), (503, True), (403, False)]:
            execute = AsyncMock()
            response = httpx.Response(status, json={'allowed': allowed})
            mock_client = AsyncMock()
            mock_client.__aenter__.return_value = mock_client
            mock_client.post.return_value = response
            with patch.dict(os.environ, {'GENERATION_PIPELINE_TOKEN': 'x' * 64,
                    'GENERATION_PIPELINE_REVIEW_URL': 'https://web.invalid/review'}), \
                 patch('flux3_pipeline.upsample', AsyncMock(return_value='approved-looking caption')), \
                 patch('flux3_pipeline.httpx.AsyncClient', return_value=mock_client):
                with self.assertRaises((ValueError, RuntimeError)):
                    await execute_pipeline(SimpleNamespace(url='http://gpu.invalid'), payload(), 'b' * 32,
                        {'t2i': 'official system'}, execute, 10)
            execute.assert_not_called()

    async def test_block_is_distinguished_from_bad_or_unavailable_review_responses(self):
        import httpx
        from types import SimpleNamespace
        for status, verdict, expected in [
            (200, {'allowed': False, 'code': 'MODERATION_BLOCKED', 'moderation': {'source': 'ai', 'category': 'sexual'}}, 'MODERATION_BLOCKED'),
            (503, {'allowed': False, 'code': 'MODERATION_UNAVAILABLE'}, 'MODERATION_UNAVAILABLE'),
            (200, {'allowed': False}, 'MODERATION_UNAVAILABLE'),
            (200, [], 'MODERATION_UNAVAILABLE'),
        ]:
            execute = AsyncMock()
            mock_client = AsyncMock()
            mock_client.__aenter__.return_value = mock_client
            mock_client.post.return_value = httpx.Response(status, json=verdict)
            with patch.dict(os.environ, {'GENERATION_PIPELINE_TOKEN': 'x' * 64,
                    'GENERATION_PIPELINE_REVIEW_URL': 'https://web.invalid/review'}), \
                 patch('flux3_pipeline.upsample', AsyncMock(return_value='expanded caption')), \
                 patch('flux3_pipeline.httpx.AsyncClient', return_value=mock_client):
                with self.assertRaises(PipelineModerationError) as caught:
                    await execute_pipeline(SimpleNamespace(url='http://gpu.invalid'), payload(), 'b' * 32,
                        {'t2i': 'system'}, execute, 10)
            self.assertEqual(caught.exception.details['code'], expected)
            execute.assert_not_called()


class ServiceAuthenticationTests(unittest.TestCase):
    def test_service_authentication_is_fail_closed(self):
        import main
        from fastapi import HTTPException
        with patch.object(main, 'LB_SHARED_TOKEN', ''):
            with self.assertRaises(HTTPException) as caught: main.authorize(None)
            self.assertEqual(caught.exception.status_code, 503)
        with patch.object(main, 'LB_SHARED_TOKEN', 'x' * 64):
            for value in (None, 'wrong'):
                with self.assertRaises(HTTPException) as caught: main.authorize(value)
                self.assertEqual(caught.exception.status_code, 401)
            main.authorize('x' * 64)


if __name__ == '__main__': unittest.main()

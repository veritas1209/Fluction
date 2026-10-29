"""Approximate queue wait ONLY, excluding the incoming job's generation time."""
import heapq
import math
import statistics


def steps(prompt):
    metadata = prompt.get('__fluction_flux3__', {})
    if isinstance(metadata, dict) and type(metadata.get('steps')) is int and 1 <= metadata['steps'] <= 100:
        return metadata['steps']
    values = [node.get('inputs', {}).get('steps') for node in prompt.values() if isinstance(node, dict)]
    return max([int(value) for value in values if isinstance(value, (int, float)) and 1 <= value <= 100] or [8])


def estimate_wait(jobs, completed, slots, now):
    if slots <= 0:
        return None
    samples = [float(job['result']['execution_seconds']) / steps(job['prompt'])
               for job in completed if isinstance(job.get('result'), dict)
               and isinstance(job['result'].get('execution_seconds'), (int, float))
               and 0 < job['result']['execution_seconds'] < 1800]
    seconds_per_step = max(.25, min(30., statistics.median(samples))) if samples else 3.75
    def duration(job): return max(5., steps(job['prompt']) * seconds_per_step)
    running = [j for j in jobs if j['state'] == 'running']
    timeline = [max(5., duration(j) - max(0., now-j['updated_at'])) for j in running]
    timeline += [0.] * max(0, slots-len(timeline))
    # Recovery may temporarily report more running jobs than usable slots.
    if len(timeline) > slots:
        overflow = timeline[slots:];timeline = timeline[:slots];heapq.heapify(timeline)
        for cost in overflow: heapq.heappush(timeline, heapq.heappop(timeline)+cost)
    heapq.heapify(timeline)
    for job in sorted((j for j in jobs if j['state']=='queued'), key=lambda j:(-j['priority'],j['created_at'])):
        heapq.heappush(timeline,heapq.heappop(timeline)+duration(job))
    return math.ceil(timeline[0])

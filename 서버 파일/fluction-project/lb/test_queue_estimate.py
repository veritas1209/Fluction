import unittest
from queue_estimate import estimate_wait


def job(state='queued', steps=8, priority=0, created=0, updated=0):
    return dict(state=state, prompt={'sampler': {'inputs': {'steps':steps}}}, priority=priority,
                created_at=created, updated_at=updated)


class EstimateTests(unittest.TestCase):
    def test_idle_excludes_own_generation(self):
        self.assertEqual(estimate_wait([], [], 2, 10), 0)
        self.assertIsNone(estimate_wait([], [], 0, 10))

    def test_two_slots_and_strict_over_one_minute(self):
        self.assertEqual(estimate_wait([job() for _ in range(4)], [], 2, 0), 60)
        self.assertGreater(estimate_wait([job() for _ in range(6)], [], 2, 0), 60)

    def test_running_elapsed_and_observed_speed(self):
        completed = dict(job('done'), result={'execution_seconds':16})
        self.assertEqual(estimate_wait([job('running', updated=0)], [completed], 1, 10), 6)
        self.assertEqual(estimate_wait([job(steps=28)], [completed], 1, 0), 56)

if __name__ == '__main__': unittest.main()

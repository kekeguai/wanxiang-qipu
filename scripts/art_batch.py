"""Run image downloads with a bounded queue that stops refilling on refusal."""
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from antibot import AntiBotError


def fetch_bounded(jobs, fetch, max_workers=10):
    results = []
    iterator = iter(jobs)
    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        pending = set()
        for _ in range(max_workers):
            try:
                pending.add(pool.submit(fetch, next(iterator)))
            except StopIteration:
                break

        while pending:
            done, pending = wait(pending, return_when=FIRST_COMPLETED)
            completed = []
            refusal = None
            for future in done:
                try:
                    completed.append(future.result())
                except AntiBotError as error:
                    refusal = refusal or error
            if refusal:
                for future in pending:
                    future.cancel()
                raise refusal
            results.extend(completed)
            for _ in range(len(done)):
                try:
                    pending.add(pool.submit(fetch, next(iterator)))
                except StopIteration:
                    break
    return results

"""Conformance runner for the metered electric-cooking test vectors.

The runner feeds each test vector case to the implementation under test through an
adapter, compares the outputs with the hand-worked expected values, and writes a
conformance report. It never computes an expected value itself.
"""

__version__ = "0.1.0"

RUNNER_NAME = "ecooking-validation"

__all__ = ["RUNNER_NAME", "__version__"]

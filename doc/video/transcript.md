# Walkthrough video: narration

The narration of `walkthrough.mp4` (2 minutes 25 seconds), by section. The video's subtitles are
in `walkthrough.srt`.

## What it is

When an electric stove's meter readings become carbon credits, software does the maths. Methodologies ask verifiers to check that software, but none of them yet sets out how it should be tested.

This package proposes a way: an open set of test cases, a checklist and a procedure that any verifier or developer can use.

## Why it exists

Real projects show where the hard part sits: before the equations. A reading above what a stove can draw. A day with no data. The same row counted twice.

Checking the formulas alone would miss every one of them.

## What's inside

There are four parts. A checklist of 36 requirements, from the device to the registry. 44 test cases, each worked out by hand from the methodology. A runner that plugs into any system. And a five-step procedure for the verifier.

## How to use it

Using it takes three steps. First, write down your choices. Where the rules can be read two ways, you declare which reading your system follows.

Second, connect your system with a small adapter. It passes each test case in and the answer back out, so your source code stays private.

Third, run the suite.

## Results

You get a conformance report. It names the suite release, your software build and your declarations, and gives every case a verdict: passed, failed, not applicable or undeclared.

## Reading the results

Then read it. When a case fails and your answer matches a known mistake, such as adding up readings without checking the stove's limit, the report names that mistake.

Undeclared means a choice you still have to make. Not applicable means the case tests a reading you didn't choose.

## The verifier's turn

Then the verifier takes over. It repeats the run with the answers hidden, adds fresh cases you haven't seen, and recalculates a sample of real devices from their raw readings.

## Closing

One shared, open test, so a calculation checked once can be trusted by every verifier and registry. It's offered to crediting programmes as a proposal, prepared for Loughborough University under the MECS programme.

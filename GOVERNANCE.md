# Governance

## Keeping the test independent

CarbonMarketsHQ maintains this repository and also develops dMRV software that can be tested
against it. So that the test stays independent of any system it tests, two things are not
decided by the maintainer alone.

- **Expected outputs:** a new or corrected expected output needs two independent hand
  calculations, or one hand calculation and a crediting programme's published calculation
  tool, at least one of them by someone outside CarbonMarketsHQ. An expected output is never
  taken from running an implementation.
- **Pass marks and procedure values:** changes to the acceptance threshold, the production
  sample, the treatment of failed cases and the re-test triggers are decided by a review group
  that includes a crediting programme or verifier, and developers.

Until the review group is formed, such changes are proposed as pull requests and held open for
its review.

## Changes

A vector is never edited in place. A correction produces a new vector version and a new package
release, recorded in `CHANGELOG.md`. Defects found in a released vector are published as
advisories on the repository, naming the affected releases.

## Custody

The repository can move to a neutral custodian when one is agreed. Contributions are signed off
under the Developer Certificate of Origin (`git commit -s`), with no contributor licence
agreement.

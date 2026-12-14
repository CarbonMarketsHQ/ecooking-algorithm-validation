# Governance

## Who holds what

The copyright in this package belongs to Loughborough University, for which CarbonMarketsHQ
prepared it under the Modern Energy Cooking Services (MECS) programme. CarbonMarketsHQ maintains
the repository.

CarbonMarketsHQ also develops dMRV software that will be tested against this package. To keep
the tests independent of any system they test, two things are not decided by CarbonMarketsHQ
alone.

- **Expected outputs:** a new or corrected expected output needs two independent hand
  calculations, or one hand calculation and a crediting programme's published calculation
  tool, at least one of them by someone outside CarbonMarketsHQ. An expected output is never
  taken from running an implementation.
- **Pass marks and procedure parameters:** changes to the acceptance threshold, the production
  sample, the treatment of failed cases and the re-test triggers are decided by a steering group
  with MECS, a crediting programme or VVB, and developers.

Until the steering group is formed, such changes are proposed as pull requests and held open
for its review.

## Changes

A vector is never edited in place. A correction produces a new vector version and a new package
release, recorded in `CHANGELOG.md`. Defects found in a released vector are published as
advisories on the repository, naming the affected releases.

## Custody

The repository can move to a neutral custodian when one is agreed. Contributions are signed off
under the Developer Certificate of Origin (`git commit -s`), with no contributor licence
agreement.

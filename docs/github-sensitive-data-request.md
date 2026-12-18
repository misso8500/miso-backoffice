# GitHub Support request draft

Subject — Remove cached sensitive data and pull request references after repository history rewrite

Repository — misso8500/miso-backoffice (now private)

Local operational files containing potential personal identifiers and payroll information were previously committed to this repository. Personal identifiers cannot be rotated like credentials. We rewrote all 16 branch histories, removing tmp/ and data/miso-backoffice.sqlite. We verified that the affected file objects were absent from the rewritten branch histories.

First affected commit identified from the original history — d498de3b839404f6dcacb47c8b60c85f26ab5be4

Affected pull requests in the original mirror — 34, numbered #3 through #36 inclusive. No Git LFS pointers were found among the affected files.

Please remove references to affected commits from these PRs, clear cached views, and run server-side garbage collection where applicable. Please confirm any remaining references or additional steps we should take. We can supply further commit identifiers privately if needed.

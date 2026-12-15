-- Apply once as the directory owner after 2026-12-13-directory-reconsent,
-- before enabling discovery. Drain old reads and pause approval writers.
-- Inherited approvals cannot be distinguished from subsequent reviews.
-- Reset all listings, including inactive ones. Replaying resets new approvals too.
BEGIN;
LOCK TABLE directory.profiles IN ACCESS EXCLUSIVE MODE;

-- review_profile retires the old UUID and clears approved_revision on withdrawal.
UPDATE directory.profiles SET listed = false WHERE listed;
COMMIT;

-- Before relisting, check slugs against authoritative historical reservations
-- where available. Resolve conflicts and reserve known retired store IDs in
-- directory.identifiers as store IDs. Deleted pre-registry IDs cannot be
-- reconstructed here. Leave uncertain profiles hidden if historical separation
-- is required. A trusted curator must review the current profile and revision
-- together, then submit that exact UUID as approved_revision with listed=true.

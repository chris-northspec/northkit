## What changed

## Checks
- [ ] Tests added or updated
- [ ] New tables and columns have `COMMENT`s (DB-14)
- [ ] Site-owned tables have `site_id`, forced RLS, composite `(site_id, id)` keys and an isolation fixture
- [ ] No secrets, keys or employer material; nothing calls home
- [ ] Screens pass axe at 1280 and 390 × 844
- [ ] New dependencies are on the allow-list (or an approved condition) and recorded in `docs/dependencies.md`
- [ ] CHANGELOG updated

## Industrial quality bar (standard 16, section 17; every new or changed screen)
- [ ] One focal point, and one primary teal button
- [ ] A layout chosen for the task
- [ ] Tokens only
- [ ] One of each component (the suite's tab, row, menu, panel, toast, chip and chart)
- [ ] Every state designed: empty (first use and no matches), skeleton loading, error with a reference, success, partial, no permission, offline and slow
- [ ] Code type for codes; tabular figures for quantities and money
- [ ] Keyboard paths for every task
- [ ] WCAG 2.2 AA
- [ ] Checked at 1440, 1280, 1024, 768 and 360 px
- [ ] Light and dark
- [ ] No generic copy

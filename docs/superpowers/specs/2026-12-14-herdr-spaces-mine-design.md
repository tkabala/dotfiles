# Own Spaces list for the Herdr app

**Why:** the shipped Spaces list can't sort machines, its new-space "+" is too small to hit,
and folding machines isn't wanted.

**Approaches:** (picked) copy `sheet-side` to `mods/sheet-side-mine/` and point only the
Spaces block of `layouts/mine.json` at it — keeps git/worktree/reconnect/login handling, but
Herdr updates must be merged by hand. Rejected: a from-scratch Spaces list (far more work).

**Design:**
- Drag a machine header onto another to take its place, this computer included; saved in
  the mod's storage as `machines.order` ("" = this computer). Unsaved machines go last,
  in the old order (this computer, then alphabetical). Logic in `order.js`, tested.
- Header "+" is a 22px button with the plus icon; the empty-machine "New space there" row
  is 32px with a 22px plus box; on the narrow rail a "+" cell follows each connected
  machine's spaces.
- No folding: chevron and fold-on-click removed; every machine is open.

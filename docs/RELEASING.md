# Releasing

1. Raise `version` in `package.json`, run `npm install` to update the lockfile, and merge both to `main`.
2. In GitHub, open **Actions > Release > Run workflow** on `main`.
3. The workflow builds the installers for macOS (Apple silicon and Intel), Windows and Linux. It tests each packaged app, including an upgrade with saved connections, and puts the installers in a draft release.
4. Edit the notes of the draft, then publish it. Publishing creates the tag.

Running the workflow again replaces the files in the draft. A version that is already public is never changed.

To run the same tests on your computer:

```bash
npm run dist
npm run test:packaged
```

Keep `"name": "data-pup"` in `package.json`. Saved connections and their keychain entry are stored under that name.

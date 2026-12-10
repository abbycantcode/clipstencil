# Release on GitHub

The public extension UUID is `screenshotter@abbycantcode.github.io`. Reuse it for updates. The development UUID is `screenshotter@local`. Disable the development copy if you test the public build in the same desktop session.

## Build the release ZIP

Build from the `main` revision you plan to tag. Increase the integer `version` in [metadata.json](../extension/metadata.json) for each update. It is independent of the Git tag.

```sh
SCREENSHOTTER_SOURCE_URL='https://github.com/abbycantcode/clipstencil' \
  SCREENSHOTTER_RELEASE_UUID='screenshotter@abbycantcode.github.io' \
  tools/package.sh
```

The script writes the ZIP and its SHA-256 checksum to `dist/`. Verify the checksum and test the release ZIP on GNOME 46.

```sh
archive=clipstencil.shell-extension.zip
(cd dist && sha256sum -c "$archive.sha256")

test_extension=$(mktemp -d)
unzip -q "dist/$archive" -d "$test_extension"
tests/nested.sh --headless "$test_extension"
```

## Publish

1. Push the source to the public repository and check the results in **Actions**.
2. Open **Releases → Draft a new release**. Choose a tag that points at the tested source revision.
3. Add release notes (see [the first release notes](releases/first-public.md)) and attach the `.shell-extension.zip` and `.shell-extension.zip.sha256` files from `dist/`.
4. Publish the release and confirm that both assets are downloadable. GitHub also supplies source archives for the tag.

See [GitHub’s release instructions](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository).

## GNOME Extensions store builds

Build the store variant in a separate folder.

```sh
SCREENSHOTTER_SOURCE_URL='https://github.com/abbycantcode/clipstencil' \
  SCREENSHOTTER_RELEASE_UUID='screenshotter@abbycantcode.github.io' \
  SCREENSHOTTER_EGO=1 tools/package.sh dist/ego
```

The store build omits the store-managed integer version and defaults clipboard shortcuts to off. The Copy button still works. Follow the [GNOME Shell Extensions review guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html).

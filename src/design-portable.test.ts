import { test } from "node:test";
import assert from "node:assert/strict";
import { designAssets, importDesign, portableDesign, publicAssetPath } from "../shared/design-portable";
import { defaultTheme, type Theme } from "../shared/types";
import { resolveVideo } from "../shared/video";

const image = "/api/public/design-assets/12345678-aaaa-bbbb-cccc-123456789012";
const font = image.replace("aaaa", "eeee");

test("legacy design exports retain local library artwork and font references", () => {
  const local: Theme = {
    ...defaultTheme, logo: image, homepage: { ...defaultTheme.homepage, artworkImage: image },
    studio: {
      version: 1,
      home: { id: "front", kind: "stack", css: { backgroundImage: image }, children: [
        { id: "cover", kind: "image", src: { bind: "homepage.image", fallback: image } },
        { id: "posts", kind: "feed", css: { compact: { fontAsset: font } } },
      ] },
    },
  };
  assert.deepEqual(designAssets(local), [image, font]);
  const { design } = importDesign(JSON.stringify(portableDesign(local)), defaultTheme);
  assert.deepEqual(design.studio, local.studio);
  assert.equal(design.logo, image);
});

test("only exact local media paths qualify for preview checks", () => {
  for (const path of [image, font, image + ".webm", image + ".mp4"]) assert.ok(publicAssetPath(path));
  for (const path of [image + "?design_preview=token", image + "/..", image + ".svg", "https://example.org" + image]) {
    assert.equal(publicAssetPath(path), false);
  }
  assert.equal(resolveVideo(image), undefined);
  assert.equal(resolveVideo(image + ".mp4")?.src, image + ".mp4");
});

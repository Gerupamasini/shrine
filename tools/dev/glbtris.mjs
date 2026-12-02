// triangles per mesh of GLB files: node tools/dev/glbtris.mjs a.glb ...
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
for (const f of process.argv.slice(2)) {
  const doc = await io.read(f);
  let total = 0; const per = [];
  for (const m of doc.getRoot().listMeshes()) {
    let t = 0;
    for (const p of m.listPrimitives()) { const i = p.getIndices(); t += (i ? i.getCount() : p.getAttribute("POSITION").getCount()) / 3; }
    total += t; per.push([m.getName(), t]);
  }
  per.sort((a, b) => b[1] - a[1]);
  console.log(f.split("/").pop(), Math.round(total), per.slice(0, 4).map(([n, t]) => `${n}:${Math.round(t)}`).join(" "));
}

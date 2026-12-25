import {
  makeMandala,
  mandalaDefaults,
  parseSVG,
  rosetteSeed,
  SAMPLE,
  snapshotSVG,
} from "../document/svg";

// Keep the original open strokes as a single seed group per design. The
// mandala engine generates the instances, rather than loading flattened art.
function motif(id: string, paths: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="120mm" height="120mm" viewBox="0 0 120 120">
<g id="${id}-motif" fill="none" stroke-linecap="round" stroke-linejoin="round">
${paths}
</g>
</svg>`;
}

const ringless = {
  "flowing-ribbon": {
    copies: 8,
    phase: -10,
    seed: motif(
      "flowing-ribbon",
      `  <path stroke="#432850" stroke-width="1.25" d="M 66 59 C 76 48 90 43 99 49 C 108 55 102 66 111 68"/>
  <path stroke="#a54056" stroke-width="0.83" d="M 71 63 C 82 53 92 48 98 54 C 104 60 101 69 107 74"/>`,
    ),
  },
  "curled-interlace": {
    copies: 9,
    phase: 7,
    seed: motif(
      "curled-interlace",
      `  <path stroke="#204641" stroke-width="1.18" d="M 66 58 C 79 62 91 70 101 61 C 110 53 104 43 96 44 C 88 45 87 54 94 55 C 99 56 101 51 98 49"/>
  <path stroke="#917036" stroke-width="0.83" d="M 73 54 C 83 52 92 45 102 47 C 111 49 113 59 106 64 C 102 67 97 66 96 62"/>
  <path stroke="#54796b" stroke-width="0.69" d="M 76 62 C 83 70 93 73 101 71"/>`,
    ),
  },
  "asymmetric-wave": {
    copies: 6,
    phase: 0,
    seed: motif(
      "asymmetric-wave",
      `  <path stroke="#233756" stroke-width="1.35" d="M 66 63 C 78 66 78 41 93 39 C 106 37 108 56 111 65 C 113 71 116 72 117 71"/>
  <path stroke="#2d6c9b" stroke-width="0.95" d="M 72 69 C 83 66 83 51 93 47 C 101 44 104 52 105 59"/>
  <path stroke="#b95640" stroke-width="0.83" d="M 86 66 C 91 55 98 54 99 62 C 100 70 104 75 110 74"/>`,
    ),
  },
};

type SampleId = "rosette" | "tag" | keyof typeof ringless;

export const samples: readonly { id: SampleId; label: string }[] = [
  { id: "rosette", label: "Rosette sample" },
  { id: "tag", label: "Laser tag sample" },
  { id: "flowing-ribbon", label: "Flowing Ribbon" },
  { id: "curled-interlace", label: "Curled Interlace" },
  { id: "asymmetric-wave", label: "Asymmetric Wave" },
];

export function sample(id: SampleId) {
  if (id === "tag")
    return {
      snapshot: snapshotSVG("sample-tag.svg", parseSVG(SAMPLE)),
      path: [0],
    };
  const result =
    id === "rosette"
      ? makeMandala(parseSVG(rosetteSeed), [3], mandalaDefaults)
      : makeMandala(parseSVG(ringless[id].seed), [0], {
          ...mandalaDefaults,
          rings: 1,
          copies: ringless[id].copies,
          phase: ringless[id].phase,
        });
  return { snapshot: snapshotSVG(`${id}.svg`, result.svg), path: result.path };
}

// Original ASE bytes, independent of the app encoder. Two named normal RGB
// blocks: Dusk (.125, .5, .875) and Élan 💠 (0, .25, 1).
export const sampleAse = () =>
  Buffer.from(
    "415345460001000000000002" +
      "00010000001e0005004400750073006b0000524742203e0000003f0000003f6000000002" +
      "000100000024000800c9006c0061006e0020d83ddca0000052474220000000003e8000003f8000000002",
    "hex",
  );

export const sampleSwatches = [
  { name: "Dusk", hex: "#2080df", alpha: 1 },
  { name: "Élan 💠", hex: "#0040ff", alpha: 1 },
];

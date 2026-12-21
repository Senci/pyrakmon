export const booleanOperations = [
  "add",
  "subtract",
  "intersect",
  "xor",
  "divide",
] as const;
export type BooleanOperation = (typeof booleanOperations)[number];
export const maxBooleanOperands = 32;

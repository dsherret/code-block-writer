import { step } from "gagen";

export const checkout = step({
  uses: "actions/checkout@v7",
});

export const setupDeno = step({
  uses: "denoland/setup-deno@v2",
});

export const setupNode = step({
  uses: "actions/setup-node@v7",
  with: {
    "node-version": "26.x",
  },
});

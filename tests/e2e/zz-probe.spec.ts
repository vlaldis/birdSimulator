import { test } from "@playwright/test";
import { probeFlight } from "./probe";
import { controlTime, ignoreRealInput, playGame } from "./game";

test("probe", async () => {
  test.setTimeout(450_000);
  const end = Date.now() + 380_000;
  for (let i = 0; Date.now() < end; i++) {
    try {
      await playGame(async (page) => {
        await ignoreRealInput(page);
        await probeFlight(page, await controlTime(page));
      });
    } catch (error) {
      console.log(`PROBE FAILED ${i} ${String(error).slice(0, 200)}`);
    }
  }
});

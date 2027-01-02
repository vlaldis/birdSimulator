import type { Page } from "@playwright/test";
import { birdState, controlTime } from "./game";

type Clock = Awaited<ReturnType<typeof controlTime>>;
const press = (page: Page, code: string) =>
  page.evaluate(
    (code) => window.dispatchEvent(new KeyboardEvent("keydown", { code })),
    code,
  );
const release = (page: Page, code: string) =>
  page.evaluate(
    (code) => window.dispatchEvent(new KeyboardEvent("keyup", { code })),
    code,
  );

export async function probeFlight(page: Page, clock: Clock) {
  const at = async () => {
    const b = await birdState(page);
    return `${b.mode} x ${b.x.toFixed(1)} y ${b.y.toFixed(1)} z ${b.z.toFixed(1)} yaw ${b.yaw.toFixed(3)}`;
  };
  const first = await at();
  await press(page, "KeyD");
  await clock.playUntil({ value: "yaw", atLeast: 0.4 });
  const turned = await at();
  await release(page, "KeyD");
  await page.evaluate(() => {
    const w = window as unknown as { n: number };
    w.n = 0;
    const c = () => {
      w.n++;
      setTimeout(() => requestAnimationFrame(c));
    };
    c();
  });
  const from = Date.now();
  let result = "hit";
  try {
    await clock.playUntil({ mode: "falling" });
  } catch {
    result = "NEVER";
  }
  const ms = Date.now() - from;
  console.log(
    `\nPROBE FLIGHT ${result} after ${ms} ms, ${await page.evaluate(() => (window as unknown as { n: number }).n)} pictures | start ${first} | turned ${turned} | end ${await at()}`,
  );
  if (result === "NEVER") throw new Error("never");
}

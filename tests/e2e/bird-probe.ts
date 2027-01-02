import type { Page } from '@playwright/test';
export const steerAtTallHouse = (page: Page) =>
  page.evaluate(() => {
    const { getState, buildings } = window.birdSimulator;
    const start = getState();
    const metresAhead = ({ x, z }: { x: number; z: number }) =>
      Math.sin(start.yaw) * (x - start.x) - Math.cos(start.yaw) * (z - start.z);
    const distance = ({ x, z }: { x: number; z: number }) => Math.hypot(x - start.x, z - start.z);
    const target = buildings
      .filter((house) => house.width > 5 && house.height > start.y + 2 && metresAhead(house) > 20)
      .reduce((a, b) => (distance(a) < distance(b) ? a : b));
    navigator.getGamepads = () => {
      const { x, z, yaw } = getState();
      const error = Math.atan2(target.x - x, z - target.z) - yaw;
      const turn = Math.max(-1, Math.min(1, 2 * Math.atan2(Math.sin(error), Math.cos(error))));
      return [{ connected: true, axes: [turn, 0], buttons: [] } as unknown as Gamepad];
    };
  });

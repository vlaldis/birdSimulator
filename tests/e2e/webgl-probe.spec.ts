import { _electron as electron, test } from '@playwright/test';

// Temporary: finds the flags that draw the game on a CI machine.
const variants: Record<string, string[]> = {
  current: ['--enable-unsafe-swiftshader'],
  angle: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  'gl+angle': ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  shm: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
  sandbox: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox'],
  inprocess: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--in-process-gpu'],
};
for (const [name, flags] of Object.entries(variants)) {
  test(`probe ${name}`, async () => {
    const app = await electron.launch({
      args: ['.', '--no-sandbox', '--enable-logging=stderr', ...flags],
    });
    const log: string[] = [];
    app.process().stderr?.on('data', (data) => log.push(String(data)));
    try {
      const page = await app.firstWindow();
      page.on('console', (message) => log.push(`console: ${message.text()}\n`));
      page.on('pageerror', (error) => log.push(`pageerror: ${error.message}\n`));
      for (const wait of [0, 1500, 3000]) {
        await page.waitForTimeout(wait);
        console.log(name, wait, await page.evaluate(() => {
          const gl = document.querySelector('canvas')?.getContext('webgl2');
          const info = gl?.getExtension('WEBGL_debug_renderer_info');
          return JSON.stringify({ game: window.birdSimulator !== undefined, canvas: !!document.querySelector('canvas'),
            lost: gl?.isContextLost(), renderer: gl && gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) });
        }));
      }
      await page.screenshot({ path: test.info().outputPath('probe.png') });
      console.log(name, JSON.stringify(await app.evaluate(({ app }) => app.getGPUFeatureStatus())));
    } finally {
      await app.close();
      console.log(name, 'LOG', log.join('').split('\n').filter((line) => /gpu|gl|vulkan|angle|swift|context|shm|error/i.test(line)).slice(0, 25).join('\n'));
    }
  });
}

import { _electron as electron, test } from '@playwright/test';
import { birdState, controlTime, ignoreRealInput, playGame, withEmptyData } from './game';
import { steerAtTallHouse } from './bird-probe';

test('starts', async () => {
  test.setTimeout(300_000);
  const end = Date.now() + 240_000;
  const count = { early: [0, 0], late: [0, 0] };
  for (let i = 0; Date.now() < end; i++) {
    for (const way of ['early', 'late'] as const) {
      await withEmptyData(async (folder) => {
        const args = ['.', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', `--user-data-dir=${folder}`];
        if (process.platform === 'linux') args.push('--no-sandbox');
        const app = await electron.launch({ args });
        let error = '';
        app.process().stderr?.on('data', (data) => (error += String(data)));
        if (way === 'early') await app.evaluate(({ app }) => app.getPath('userData'));
        const page = await app.firstWindow();
        let url = '';
        for (let tries = 0; tries < 100; tries++) {
          url = await page.evaluate(() => (document.readyState === 'loading' ? '' : location.href)).catch(() => '');
          if (/^(app|chrome-error):/.test(url)) break;
          await new Promise((done) => setTimeout(done, 30));
        }
        if (way === 'late') await app.evaluate(({ app }) => app.getPath('userData'));
        count[way][0]!++;
        if (!url.startsWith('app:')) {
          count[way][1]!++;
          console.log(`PROBE ${way} ${url} ${/markResourceTiming/.test(error)}`);
        }
        await app.close();
      });
    }
  }
  console.log(`PROBE STARTS early ${count.early[1]} of ${count.early[0]} failed, late ${count.late[1]} of ${count.late[0]}`);
});

test('flights', async () => {
  test.setTimeout(220_000);
  const end = Date.now() + 140_000;
  for (let i = 0; Date.now() < end; i++) {
    await playGame(async (page) => {
      await ignoreRealInput(page);
      const clock = await controlTime(page);
      const from = Date.now();
      await steerAtTallHouse(page);
      await clock.playUntil({ mode: 'falling' });
      const { x, y, z, landsIn } = await birdState(page);
      console.log(`PROBE HIT ${Date.now() - from} ms x ${x.toFixed(1)} y ${y.toFixed(1)} z ${z.toFixed(1)} lands in ${landsIn.toFixed(2)}`);
    });
  }
});

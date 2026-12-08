import { runSmoketest } from './smoketest';
import { startApp } from './app';

const root = document.getElementById('app')!;
if (new URLSearchParams(location.search).has('diagnose')) {
  import('./smoketest.css');
  runSmoketest(root);
} else {
  import('./style.css');
  startApp(root);
}

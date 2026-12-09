import './style.css';
import { runSmoketest } from './smoketest';
import { startApp } from './app';

const root = document.getElementById('app')!;
if (new URLSearchParams(location.search).has('diagnose')) runSmoketest(root);
else startApp(root);

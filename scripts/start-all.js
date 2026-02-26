'use strict';

/**
 * Starts both the API and Frontend servers as child processes.
 * Handles forwarding signals for graceful shutdown.
 */

const { fork } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

const children = [];

function startProcess(name, script) {
  const child = fork(script, [], {
    cwd: ROOT,
    env: { ...process.env },
    stdio: 'inherit',
  });

  child.on('exit', (code, signal) => {
    console.log(`[start-all] ${name} exited (code=${code}, signal=${signal})`);
    // If one process dies, shut everything down
    shutdown();
  });

  child.on('error', (err) => {
    console.error(`[start-all] ${name} error:`, err.message);
    shutdown();
  });

  children.push({ name, child });
  return child;
}

function shutdown() {
  console.log('[start-all] shutting down all processes');
  children.forEach(({ name, child }) => {
    if (!child.killed) {
      console.log(`[start-all] sending SIGTERM to ${name}`);
      child.kill('SIGTERM');
    }
  });

  setTimeout(() => {
    children.forEach(({ name, child }) => {
      if (!child.killed) {
        console.log(`[start-all] force-killing ${name}`);
        child.kill('SIGKILL');
      }
    });
    process.exit(1);
  }, 12000);
}

// Start services
console.log('[start-all] starting move37 services...');
startProcess('api', path.join(ROOT, 'api', 'server.js'));
startProcess('frontend', path.join(ROOT, 'frontend', 'server.js'));

// Forward signals
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

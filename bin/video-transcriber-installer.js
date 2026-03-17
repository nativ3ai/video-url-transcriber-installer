#!/usr/bin/env node
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SOURCE_REPO = 'https://github.com/nativ3ai/universal-video-transcriber.git';
const HERMES_HOME = process.env.HERMES_HOME || path.join(os.homedir(), '.hermes');
const TARGET_DIR = path.join(HERMES_HOME, 'skills', 'research', 'video-url-transcriber');

function print(msg = '') {
  process.stdout.write(`${msg}\n`);
}

function run(cmd, opts = {}) {
  return execSync(cmd, { stdio: 'pipe', encoding: 'utf8', ...opts }).trim();
}

function hasCmd(cmd) {
  try {
    run(`command -v ${cmd}`);
    return true;
  } catch {
    return false;
  }
}

function usage() {
  print('Video URL Transcriber Installer');
  print('');
  print('Usage:');
  print('  video-transcriber-installer guide [--short]');
  print('  video-transcriber-installer doctor');
  print('  video-transcriber-installer install-missing');
  print('  video-transcriber-installer install-hermes [--repo <url>] [--force]');
  print('  video-transcriber-installer bootstrap [--repo <url>] [--force]');
  print('  video-transcriber-installer verify-hermes');
  print('  video-transcriber-installer publish-check');
}

function parseValue(args, flag, fallback = '') {
  const idx = args.indexOf(flag);
  if (idx === -1) return fallback;
  return args[idx + 1] || fallback;
}

function mkdirp(p) {
  fs.mkdirSync(p, { recursive: true });
}

function copyDir(src, dst) {
  mkdirp(dst);
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function runSafe(cmd) {
  try {
    run(cmd);
    return true;
  } catch (e) {
    print(`WARN command failed: ${cmd}`);
    print(String(e.message || e));
    return false;
  }
}

function installSystemDeps() {
  const missing = [];
  if (!hasCmd('ffmpeg')) missing.push('ffmpeg');
  if (!hasCmd('yt-dlp')) missing.push('yt-dlp');

  if (missing.length === 0) {
    print('OK  system dependencies already present (ffmpeg, yt-dlp)');
    return true;
  }

  print(`Missing system dependencies: ${missing.join(', ')}`);

  if (hasCmd('brew')) {
    print('Using Homebrew to install missing dependencies...');
    return runSafe(`brew install ${missing.join(' ')}`);
  }

  if (hasCmd('apt-get')) {
    print('Using apt-get to install missing dependencies...');
    const okUpdate = runSafe('sudo apt-get update');
    const okInstall = runSafe(`sudo apt-get install -y ${missing.join(' ')}`);
    return okUpdate && okInstall;
  }

  print('No supported package manager detected (brew/apt-get).');
  print('Install manually, then rerun: video-transcriber-installer doctor');
  return false;
}

function doctor() {
  const checks = [
    ['node', hasCmd('node')],
    ['npm', hasCmd('npm')],
    ['python3', hasCmd('python3')],
    ['git', hasCmd('git')],
    ['ffmpeg', hasCmd('ffmpeg')],
    ['yt-dlp', hasCmd('yt-dlp')],
  ];

  print('Video URL Transcriber doctor');
  checks.forEach(([name, ok]) => print(`${ok ? 'OK  ' : 'MISS'} ${name}`));

  const hermesOk = fs.existsSync(HERMES_HOME);
  print(`${hermesOk ? 'OK  ' : 'WARN'} hermes_home ${HERMES_HOME}`);

  const skillOk = fs.existsSync(path.join(TARGET_DIR, 'scripts', 'transcribe_url.py'));
  print(`${skillOk ? 'OK  ' : 'INFO'} skill_install ${TARGET_DIR}`);

  const missing = checks.filter(([, ok]) => !ok).map(([n]) => n);
  if (missing.length) {
    print('');
    print(`Missing: ${missing.join(', ')}`);
    process.exitCode = 1;
    return;
  }

  if (skillOk) {
    const venvPython = path.join(TARGET_DIR, '.venv', 'bin', 'python3');
    if (fs.existsSync(venvPython)) {
      try {
        const out = run(`${venvPython} ${path.join(TARGET_DIR, 'scripts', 'transcribe_url.py')} --doctor`);
        print(out);
      } catch (e) {
        print('WARN skill doctor failed; run bootstrap again.');
      }
    }
  }

  print('');
  print('Doctor finished.');
}

function installPythonDeps(targetDir) {
  const python = hasCmd('python3') ? 'python3' : null;
  if (!python) {
    print('python3 is required');
    process.exit(1);
  }

  const venv = path.join(targetDir, '.venv');
  run(`${python} -m venv ${venv}`);
  const pip = path.join(venv, 'bin', 'pip');
  run(`${pip} install --upgrade pip setuptools wheel`);
  run(`${pip} install -r ${path.join(targetDir, 'requirements.txt')}`);
}

function installHermes(args) {
  if (!hasCmd('git')) {
    print('git is required');
    process.exit(1);
  }

  const repo = parseValue(args, '--repo', SOURCE_REPO);
  const force = args.includes('--force');

  if (fs.existsSync(TARGET_DIR)) {
    if (!force) {
      print(`Skill already installed at ${TARGET_DIR}`);
      print('Use --force to reinstall');
      return;
    }
    fs.rmSync(TARGET_DIR, { recursive: true, force: true });
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'url-transcriber-src-'));
  try {
    run(`git clone --depth 1 ${repo} ${tmp}`);

    mkdirp(TARGET_DIR);
    copyDir(path.join(tmp, 'app'), path.join(TARGET_DIR, 'app'));
    copyDir(path.join(tmp, 'skill', 'video-url-transcriber', 'scripts'), path.join(TARGET_DIR, 'scripts'));
    copyDir(path.join(tmp, 'skill', 'video-url-transcriber', 'agents'), path.join(TARGET_DIR, 'agents'));
    fs.copyFileSync(path.join(tmp, 'skill', 'video-url-transcriber', 'SKILL.md'), path.join(TARGET_DIR, 'SKILL.md'));
    fs.copyFileSync(path.join(tmp, 'requirements.txt'), path.join(TARGET_DIR, 'requirements.txt'));

    installPythonDeps(TARGET_DIR);

    print(`Installed skill bundle at ${TARGET_DIR}`);
    print(`Run with: ${path.join(TARGET_DIR, '.venv', 'bin', 'python3')} ${path.join(TARGET_DIR, 'scripts', 'transcribe_url.py')} <url>`);
  } catch (e) {
    print(`Install failed: ${String(e.message || e)}`);
    process.exitCode = 1;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function verifyHermes() {
  const script = path.join(TARGET_DIR, 'scripts', 'transcribe_url.py');
  const venvPython = path.join(TARGET_DIR, '.venv', 'bin', 'python3');
  const ok = fs.existsSync(script) && fs.existsSync(venvPython);
  print(`${ok ? 'OK  ' : 'MISS'} hermes skill files`);
  if (!ok) {
    print('Run: video-transcriber-installer bootstrap');
    process.exitCode = 1;
    return;
  }

  try {
    const out = run(`${venvPython} ${script} --doctor`);
    print(out);
    print('Hermes transcriber skill is ready.');
  } catch (e) {
    print('Skill installed but doctor failed:');
    print(String(e.message || e));
    process.exitCode = 1;
  }
}

function guide(short = false) {
  if (short) {
    print('[video-transcriber] run: video-transcriber-installer bootstrap');
    print(`[video-transcriber] target: ${TARGET_DIR}`);
    return;
  }

  print('Quickstart');
  print('1) video-transcriber-installer doctor');
  print('2) video-transcriber-installer install-missing  # installs ffmpeg/yt-dlp when possible');
  print('3) video-transcriber-installer install-hermes');
  print('4) video-transcriber-installer verify-hermes');
  print('5) In Hermes ask naturally:');
  print('   "Transcribe this URL and give me timestamped JSON segments"');
}

function publishCheck() {
  try {
    const out = run('npm pack --dry-run', { cwd: process.cwd() });
    print(out);
    print('Publish check passed.');
  } catch (e) {
    print(`Publish check failed: ${String(e.message || e)}`);
    process.exitCode = 1;
  }
}

function bootstrap(args) {
  const depsOk = installSystemDeps();
  if (!depsOk) {
    print('System dependencies not fully installed. Continuing to skill install may fail.');
  }
  installHermes(args);
  verifyHermes();
}

const args = process.argv.slice(2);
const cmd = args[0];

if (!cmd || cmd === '-h' || cmd === '--help') {
  usage();
  process.exit(0);
}

if (cmd === 'guide') {
  guide(args.includes('--short'));
} else if (cmd === 'doctor') {
  doctor();
} else if (cmd === 'install-missing') {
  installSystemDeps();
} else if (cmd === 'install-hermes') {
  installHermes(args);
} else if (cmd === 'bootstrap') {
  bootstrap(args);
} else if (cmd === 'verify-hermes') {
  verifyHermes();
} else if (cmd === 'publish-check') {
  publishCheck();
} else {
  usage();
  process.exit(1);
}

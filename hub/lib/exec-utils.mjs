import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";

export function execFileAsync(exe, args, opts = {}) {
  const execOpts = {
    maxBuffer: opts?.maxBuffer ?? 16 * 1024 * 1024,
    windowsHide: true,
    shell: false
  };
  if (opts?.timeout !== undefined) execOpts.timeout = opts.timeout;
  if (opts?.cwd !== undefined) execOpts.cwd = opts.cwd;
  if (opts?.env !== undefined) execOpts.env = opts.env;
  if (opts?.encoding !== undefined) execOpts.encoding = opts.encoding;
  if (opts?.signal !== undefined) execOpts.signal = opts.signal;
  return new Promise((resolve, reject) => {
    execFile(exe, args, execOpts, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
      } else {
        resolve({ stdout, stderr });
      }
    });
  });
}

export function execPowershellAsync(args, opts = {}) {
  const execOpts = {
    maxBuffer: opts?.maxBuffer ?? 16 * 1024 * 1024,
    windowsHide: true,
    shell: false
  };
  if (opts?.timeout !== undefined) execOpts.timeout = opts.timeout;
  if (opts?.cwd !== undefined) execOpts.cwd = opts.cwd;
  if (opts?.env !== undefined) execOpts.env = opts.env;
  return new Promise((resolve, reject) => {
    execFile("powershell.exe", args, execOpts, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
      } else {
        resolve({ stdout, stderr });
      }
    });
  });
}

export function formatLocalDate(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function formatLocalTimestamp(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

export function buildPowershellInvocation(command, { tmpDir, prefix = "hub_ps" } = {}) {
  const utf8Prefix = "[Console]::InputEncoding = [Console]::OutputEncoding = $OutputEncoding = [System.Text.UTF8Encoding]::new($false)\r\n$ProgressPreference = 'SilentlyContinue'\r\n";
  const wrapped = utf8Prefix + String(command || "");
  const encoded = Buffer.from(wrapped, "utf16le").toString("base64");
  if (encoded.length <= 28000) {
    return {
      args: ["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
      tmpFile: null,
      mode: "encoded",
      cleanup: () => {}
    };
  }
  const dir = tmpDir || os.tmpdir();
  fs.mkdirSync(dir, { recursive: true });
  const tmpFile = path.join(dir, `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString("hex")}.ps1`);
  // Write UTF-8 with BOM so Windows PowerShell 5.1 decodes non-ASCII script characters reliably
  const bomBuf = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(wrapped, "utf8")]);
  fs.writeFileSync(tmpFile, bomBuf);
  return {
    args: ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", tmpFile],
    tmpFile,
    mode: "file",
    cleanup: () => {
      try { fs.rmSync(tmpFile, { force: true }); } catch {}
    }
  };
}

let EDIT_BACKUP_DIR = path.join(os.tmpdir(), "gemini-hub-edit-backups");
export function configureEditBackupDir(dir) {
  if (dir && typeof dir === "string") EDIT_BACKUP_DIR = dir;
}
export function getEditBackupDir() {
  return EDIT_BACKUP_DIR;
}
export function preserveFileMode(destPath, mode) {
  if (process.platform === "win32") return;
  if (typeof mode !== "number" || !Number.isFinite(mode)) return;
  try {
    fs.chmodSync(destPath, mode & 0o777);
  } catch {}
}

export function atomicWriteFilePreserveMode(targetPath, dataBuf, mode = null) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmp = `${targetPath}.tmp-${process.pid}-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`;
  try {
    fs.writeFileSync(tmp, dataBuf);
    preserveFileMode(tmp, mode);
    try {
      fs.renameSync(tmp, targetPath);
    } catch (renErr) {
      if (process.platform === "win32" && (renErr?.code === "EPERM" || renErr?.code === "EACCES") && fs.existsSync(targetPath)) {
        try { fs.chmodSync(targetPath, 0o666); } catch {}
        fs.renameSync(tmp, targetPath);
        if (typeof mode === "number" && (mode & 0o222) === 0) {
          try { fs.chmodSync(targetPath, 0o444); } catch {}
        }
      } else {
        throw renErr;
      }
    }
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch {}
    throw err;
  }
}

export function saveEditBackup(filePath, origBuf) {
  try {
    fs.mkdirSync(EDIT_BACKUP_DIR, { recursive: true });
    const safeBase = path.basename(filePath).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 48);
    const p = path.join(EDIT_BACKUP_DIR, `${Date.now()}_${crypto.randomBytes(3).toString("hex")}_${safeBase}.bak`);
    let originalMode = null;
    try {
      originalMode = fs.statSync(filePath).mode & 0o777;
    } catch {}
    fs.writeFileSync(p, origBuf);
    fs.writeFileSync(`${p}.json`, JSON.stringify({
      originalPath: filePath,
      ...(originalMode !== null ? { originalMode } : {}),
      savedAt: new Date().toISOString(),
      bytes: origBuf.length
    }));
    return p;
  } catch {
    return null;
  }
}

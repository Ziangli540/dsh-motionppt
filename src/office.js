/**
 * 渲染环境探测：操作系统、PowerPoint 桌面版、PowerPoint 交互桌面可用性、FFmpeg。
 * 只做只读探测，不启动 Office、不调用 COM、不改动信任中心或宏安全设置。
 */
import fs from 'node:fs';
import path from 'node:path';

const POWERPOINT_CANDIDATES = [
  'C:\\Program Files\\Microsoft Office\\root\\Office16\\POWERPNT.EXE',
  'C:\\Program Files (x86)\\Microsoft Office\\root\\Office16\\POWERPNT.EXE',
  'C:\\Program Files\\Microsoft Office\\Office16\\POWERPNT.EXE',
  'C:\\Program Files (x86)\\Microsoft Office\\Office16\\POWERPNT.EXE',
  'C:\\Program Files\\Microsoft Office\\Office15\\POWERPNT.EXE',
  'C:\\Program Files (x86)\\Microsoft Office\\Office15\\POWERPNT.EXE',
];

function findOnPath(names) {
  const pathValue = process.env.PATH || '';
  for (const dir of pathValue.split(path.delimiter)) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      try {
        if (fs.existsSync(candidate)) return candidate;
      } catch {
        /* 目录不可读，跳过 */
      }
    }
  }
  return null;
}

function findPowerPoint() {
  for (const candidate of POWERPOINT_CANDIDATES) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      /* 忽略 */
    }
  }
  const roots = ['C:\\Program Files\\Microsoft Office', 'C:\\Program Files (x86)\\Microsoft Office'];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    const stack = [root];
    let guard = 0;
    while (stack.length && guard < 200) {
      guard += 1;
      const current = stack.pop();
      let entries = [];
      try {
        entries = fs.readdirSync(current, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) stack.push(full);
        else if (entry.name.toUpperCase() === 'POWERPNT.EXE') return full;
      }
    }
  }
  return null;
}

export function probeEnvironment() {
  const platform = process.platform;
  const powerpoint = platform === 'win32' ? findPowerPoint() : null;
  const ffmpeg = findOnPath(['ffmpeg.exe', 'ffmpeg']);
  const ffprobe = findOnPath(['ffprobe.exe', 'ffprobe']);
  const checks = [
    {
      id: 'platform',
      ok: platform === 'win32',
      detail: platform === 'win32'
        ? 'Windows 平台，满足桌面 Office 自动化前提'
        : `当前平台 ${platform}，不满足 PowerPoint 桌面渲染前提`,
    },
    {
      id: 'powerpoint',
      ok: Boolean(powerpoint),
      detail: powerpoint ?? '未在常见安装路径找到 POWERPNT.EXE',
    },
    {
      id: 'interactive_desktop',
      ok: false,
      detail: '无法通过只读探测确认交互式桌面会话；渲染任务需在人工会话中执行',
    },
    {
      id: 'ffprobe',
      ok: Boolean(ffprobe),
      detail: ffprobe ?? '未找到 ffprobe，输出媒体核验不可用',
    },
    {
      id: 'ffmpeg',
      ok: Boolean(ffmpeg),
      detail: ffmpeg ?? '未找到 ffmpeg，音频与字幕合成不可用',
    },
  ];
  const videoReady = Boolean(powerpoint && platform === 'win32');
  return {
    probed_at: new Date().toISOString(),
    platform,
    node: process.version,
    powerpoint_path: powerpoint,
    ffmpeg_path: ffmpeg,
    ffprobe_path: ffprobe,
    checks,
    pptx_compile: 'available（纯文件编译，不需要 Office）',
    mp4_render: videoReady ? 'blocked（需人工在 PowerPoint 中执行 CreateVideo 或手动导出）' : 'unavailable（缺少 PowerPoint 桌面环境）',
    automation_note:
      'Microsoft 不支持无人值守的 Office 服务端自动化；本插件不注册服务、不常驻 COM，渲染只接受人工会话内的显式操作。',
  };
}

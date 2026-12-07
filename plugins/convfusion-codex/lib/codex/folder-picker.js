import { execFile } from 'node:child_process';
import { join as joinPickerPath } from 'node:path';
import { promisify } from 'node:util';
const run = promisify(execFile);
const macPicker = `
ObjC.import('AppKit')
function run(args) {
  const app = $.NSApplication.sharedApplication
  app.setActivationPolicy(Number($.NSApplicationActivationPolicyAccessory))
  const filename = args[0]
  const panel = filename ? $.NSSavePanel.savePanel : $.NSOpenPanel.openPanel
  panel.title = 'ConvFusion'
  if (filename) {
    panel.nameFieldStringValue = filename
    panel.allowedFileTypes = $.NSArray.arrayWithObject($('md'))
  } else {
    panel.canChooseFiles = false
    panel.canChooseDirectories = true
  }
  panel.canCreateDirectories = true
  app.activateIgnoringOtherApps(true)
  return Number(panel.runModal) === Number($.NSModalResponseOK) ? ObjC.unwrap(panel.URL.path) : ''
}
`;
const windowsPicker = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$filename = $env:CONVFUSION_PICKER_SAVE_FILENAME
$dialog = if ($filename) {
  New-Object System.Windows.Forms.SaveFileDialog
} else {
  New-Object System.Windows.Forms.FolderBrowserDialog
}
try {
  if ($filename) {
    $dialog.Title = 'ConvFusion'
    $dialog.FileName = $filename
    $dialog.Filter = 'Markdown (*.md)|*.md'
    $dialog.DefaultExt = 'md'
    $dialog.OverwritePrompt = $true
  } else {
    $dialog.Description = 'ConvFusion'
  }
  if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    if ($filename) {
      [Console]::WriteLine($dialog.FileName)
    } else {
      [Console]::WriteLine($dialog.SelectedPath)
    }
  }
} finally {
  $dialog.Dispose()
}
`;
async function pickLocalPath(filename) {
    const choose = async (exe, args, cancelCode, env = process.env) => {
        try {
            const { stdout } = await run(exe, args, { env, timeout: 120_000, maxBuffer: 32_768, windowsHide: true });
            return stdout.replace(/\r?\n$/, '') || null;
        }
        catch (error) {
            if (cancelCode !== undefined && error.code === cancelCode)
                return null;
            throw error;
        }
    };
    if (process.platform === 'darwin')
        return choose('/usr/bin/osascript', ['-l', 'JavaScript', '-e', macPicker, ...(filename ? [filename] : [])]);
    if (process.platform === 'win32') {
        const exe = joinPickerPath(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
        return choose(exe, ['-NoProfile', '-NonInteractive', '-STA', '-Command', windowsPicker], undefined, {
            ...process.env, CONVFUSION_PICKER_SAVE_FILENAME: filename ?? '',
        });
    }
    if (process.platform === 'linux' && (process.env.DISPLAY || process.env.WAYLAND_DISPLAY)) {
        try {
            const selection = filename
                ? ['--save', '--confirm-overwrite', '--filename=' + filename, '--file-filter=Markdown | *.md']
                : ['--directory'];
            return await choose('zenity', ['--file-selection', '--title=ConvFusion', ...selection], 1);
        }
        catch (error) {
            if (error.code !== 'ENOENT')
                throw error;
            const selection = filename ? ['--getsavefilename', filename, 'Markdown (*.md)'] : ['--getexistingdirectory'];
            return choose('kdialog', ['--title', 'ConvFusion', ...selection], 1);
        }
    }
    throw new Error('No local desktop file picker is available');
}
export function pickDownloadFolder() {
    return pickLocalPath();
}
export function pickMarkdownSaveFile(filename) {
    return pickLocalPath(filename);
}
//# sourceMappingURL=folder-picker.js.map
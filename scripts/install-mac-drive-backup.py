"""Opt-in daily Drive backup. Does not replace or start the existing database job."""
import os
import pathlib
import plistlib
import shutil
import subprocess
import sys

os.umask(0o077)
repo = pathlib.Path(__file__).resolve().parents[1]
home = pathlib.Path.home()
root = home / 'Library/Application Support/MisoBackoffice'
label = 'kr.miso.backoffice.drive-backup'
plist = home / 'Library/LaunchAgents' / (label + '.plist')
node = shutil.which('node')
entry = repo / 'server/drive-backup.mjs'
domain = 'gui/' + str(os.getuid())
if sys.platform != 'darwin' or not (repo / '.env.local').is_file():
    sys.exit('Requires macOS and local project configuration')
if not node or not entry.is_file() or not (repo / 'node_modules/google-auth-library').is_dir():
    sys.exit('Install Node and project dependencies first')
root.mkdir(parents=True, exist_ok=True)
if root.is_symlink() or root.stat().st_uid != os.getuid() or root.stat().st_mode & 0o077:
    sys.exit('Unsafe backup directory permissions')
job = dict(Label=label, ProgramArguments=[node, str(entry), 'backup'], WorkingDirectory=str(repo),
           StartCalendarInterval=dict(Hour=4, Minute=0), EnvironmentVariables=dict(MISO_NOTIFY='1'),
           StandardOutPath=str(root / 'drive-backup.log'), StandardErrorPath=str(root / 'drive-backup.log'),
           ProcessType='Background', Umask=0o077)
plist.parent.mkdir(exist_ok=True)
if plist.is_symlink():
    sys.exit('Unsafe agent path')
if plist.exists():
    prev = plistlib.loads(plist.read_bytes())
    if prev.get('ProgramArguments', [])[1:] != job['ProgramArguments'][1:]:
        sys.exit('LaunchAgent name already in use')
    subprocess.run(['launchctl', 'bootout', domain + '/' + label], check=False)
plist.write_bytes(plistlib.dumps(job))
subprocess.run(['plutil', '-lint', str(plist)], check=True)
subprocess.run(['launchctl', 'bootstrap', domain, str(plist)], check=True)
print('Installed daily Drive backup at 04:00 local time')

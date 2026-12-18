"""Install a user LaunchAgent. Freeze the backup code across branch switches."""
import os, plistlib, shutil, subprocess, pathlib, sys
from pathlib import Path

os.umask(0o077)
repo = Path(__file__).resolve().parents[1]
home = Path.home()
root = home/'Library/Application Support/MisoBackoffice'
label = 'kr.miso.backoffice.backup'
plist = home/'Library/LaunchAgents'/(label+'.plist')
domain = 'gui/'+str(os.getuid())
if sys.platform != 'darwin' or not (repo/'.env.local').is_file():
    sys.exit('Requires macOS and local project configuration')
node = shutil.which('node')
if not node or not (repo/'node_modules/pg').is_dir():
    sys.exit('Install Node and project dependencies first')
root.mkdir(parents=True, exist_ok=True)
if root.is_symlink() or root.stat().st_uid!=os.getuid() or root.stat().st_mode & 0o077:
    sys.exit('Unsafe backup directory permissions')
agent = root/'agent'
(agent/'postgres').mkdir(parents=True,exist_ok=True)
for f in ['load-env.mjs','postgres/backup.mjs','postgres/supabase-ca.crt']:
    shutil.copyfile(repo/'server'/f,agent/f)
modules=agent/'node_modules'
if not modules.is_symlink():
    modules.symlink_to(repo/'node_modules',target_is_directory=True)
job = dict(Label=label,ProgramArguments=[node,str(agent/'postgres/backup.mjs')],
           StartCalendarInterval=dict(Hour=3,Minute=0),
           EnvironmentVariables=dict(MISO_SOURCE_ROOT=str(repo),MISO_NOTIFY='1'),
           StandardOutPath=str(root/'backup.log'),StandardErrorPath=str(root/'backup.log'),
           ProcessType='Background',Umask=0o077)
plist.parent.mkdir(exist_ok=True)
if plist.exists():
    prev=plistlib.loads(plist.read_bytes())
    if prev.get('ProgramArguments',[None])[-1]!=job['ProgramArguments'][-1]:
        sys.exit('LaunchAgent name already in use')
    subprocess.run(['launchctl','bootout',domain+'/'+label],check=False)
plist.write_bytes(plistlib.dumps(job))
subprocess.run(['plutil','-lint',str(plist)],check=True)
subprocess.run(['launchctl','bootstrap',domain,str(plist)],check=True)
subprocess.run(['launchctl','kickstart',domain+'/'+label],check=True)
print('Installed and started',label)

"""Root-run, version-checked private client-policy installation; no secrets printed.

Run the committed script through the existing Hostinger administration channel
only after approval of the concrete release. It does not change runtime.env,
provider keys, firewall, DNS, SSH permissions or any other service.
"""
from pathlib import Path
import datetime,fcntl,hashlib,json,os,re,stat,sys,tempfile

FIELDS={'id','token','scopes','senders','senderIds','listIds','folderIds','templateIds','webhookHosts','webhookPaths','attributePrefixes','assetHosts','campaignPrefix','templatePrefix','folderName'}
SCOPES={'contacts','transactional','campaigns','reporting','webhooks','templates','provisioning'}
def validate(clients,legacy_token=None):
 if not isinstance(clients,list)or len(clients)>32:raise ValueError('INVALID_CLIENTS')
 ids=set();tokens={legacy_token}if legacy_token else set()
 for c in clients:
  if not isinstance(c,dict)or set(c)-FIELDS:raise ValueError('INVALID_CLIENT_FIELDS')
  if not isinstance(c.get('id'),str)or not re.fullmatch(r'[a-z][a-z0-9-]{1,40}',c['id'])or c['id']in ids:raise ValueError('INVALID_CLIENT_ID')
  if not isinstance(c.get('token'),str)or not re.fullmatch(r'[a-f0-9]{64}',c['token'])or c['token']in tokens:raise ValueError('INVALID_CLIENT_TOKEN')
  ids.add(c['id']);tokens.add(c['token'])
  if not isinstance(c.get('scopes'),list)or not c['scopes']or any(s not in SCOPES for s in c['scopes']):raise ValueError('INVALID_CLIENT_SCOPE')
  if not isinstance(c.get('senders'),list)or len(c['senders'])>10 or any(not isinstance(s,str)or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',s)for s in c['senders']):raise ValueError('INVALID_CLIENT_SENDER')
  for key in ['senderIds','listIds','folderIds','templateIds']:
   if key in c and(not isinstance(c[key],list)or len(c[key])>500 or any(type(v)is not int or v<1 or v>9007199254740991 for v in c[key])):raise ValueError('INVALID_RESOURCE_SCOPE')
  for key in ['webhookHosts','webhookPaths','attributePrefixes','assetHosts']:
   if key in c and(not isinstance(c[key],list)or len(c[key])>30 or any(not isinstance(v,str)or not v or len(v)>255 for v in c[key])):raise ValueError('INVALID_NAMESPACE')
  for key in ['campaignPrefix','templatePrefix','folderName']:
   if key in c and(not isinstance(c[key],str)or not c[key]or len(c[key])>150):raise ValueError('INVALID_NAMESPACE')
  if 'campaigns'in c['scopes']and(not c.get('campaignPrefix')or not c['senders']):raise ValueError('CAMPAIGN_IDENTITY_REQUIRED')
 return clients

def install(payload,base=Path('/etc/sureimports-brevo-relay'),require_root=True):
 if require_root and os.geteuid()!=0:raise ValueError('ROOT_REQUIRED')
 if not isinstance(payload,dict)or set(payload)!={'expectedVersion','clients'}:raise ValueError('INVALID_INPUT')
 if not base.is_dir()or base.is_symlink()or stat.S_IMODE(base.stat().st_mode)&0o077:raise ValueError('PRIVATE_BASE_REQUIRED')
 legacy=None
 runtime=base/'runtime.env'
 if runtime.exists():
  for line in runtime.read_text().splitlines():
   if line.startswith('BREVO_RELAY_TOKEN='):legacy=line.split('=',1)[1].strip()
 clients=validate(payload['clients'],legacy)
 directory=base/'clients';directory.mkdir(mode=0o755,exist_ok=True)
 if directory.is_symlink()or not directory.is_dir():raise ValueError('INVALID_CLIENT_DIRECTORY')
 target=directory/'clients.json'
 if target.is_symlink():raise ValueError('INVALID_CLIENT_FILE')
 with (base/'clients.lock').open('a+')as lock:
  os.chmod(base/'clients.lock',0o600);fcntl.flock(lock,fcntl.LOCK_EX)
  old=target.read_bytes()if target.exists()else None
  version=hashlib.sha256(old).hexdigest()if old is not None else None
  if payload['expectedVersion']!=version:raise ValueError('CONFIGURATION_CHANGED')
  content=(json.dumps(clients,sort_keys=True,separators=(',',':'))+'\n').encode()
  if len(content)>65536:raise ValueError('CONFIGURATION_TOO_LARGE')
  if old is not None:
   backups=base/'client-backups';backups.mkdir(mode=0o700,exist_ok=True)
   backup=backups/(datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')+'-'+version+'.json')
   fd=os.open(backup,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
   with os.fdopen(fd,'wb')as f:f.write(old);f.flush();os.fsync(f.fileno())
  fd,name=tempfile.mkstemp(prefix='.clients-',dir=directory)
  try:
   with os.fdopen(fd,'wb')as f:f.write(content);f.flush();os.fsync(f.fileno())
   os.chmod(name,0o444);os.replace(name,target)
  finally:
   if os.path.exists(name):os.unlink(name)
  return {'configured':True,'version':hashlib.sha256(content).hexdigest(),'clients':[c['id']for c in clients]}

if __name__=='__main__':
 try:
  raw=sys.stdin.buffer.read(65537)
  if len(raw)>65536:raise ValueError('INPUT_TOO_LARGE')
  print(json.dumps(install(json.loads(raw))))
 except Exception as error:
  code=str(error)if isinstance(error,ValueError)and re.fullmatch('[A-Z_]+',str(error))else'CONFIGURATION_FAILED'
  print(json.dumps({'configured':False,'code':code}));sys.exit(1)

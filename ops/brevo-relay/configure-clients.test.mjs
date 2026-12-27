import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
test('private policy installer checks versions, preserves backups and refuses ambiguous updates', () => {
 const code = `
import importlib.util,tempfile,json,pathlib,os
s=importlib.util.spec_from_file_location('installer','ops/brevo-relay/configure-clients.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
c={'id':'fixture','token':'a'*64,'scopes':['transactional'],'senders':['hello@example.test']}
with tempfile.TemporaryDirectory()as d:
 p=pathlib.Path(d);os.chmod(p,0o700)
 first=m.install({'expectedVersion':None,'clients':[c]},p,False)
 assert first['configured'] and 'token' not in json.dumps(first)
 assert (p/'clients/clients.json').stat().st_mode&0o777==0o444
 try:m.install({'expectedVersion':None,'clients':[]},p,False);raise AssertionError('Unversioned overwrite allowed')
 except ValueError as e:assert str(e)=='CONFIGURATION_CHANGED'
 second=m.install({'expectedVersion':first['version'],'clients':[]},p,False)
 assert json.loads((p/'clients/clients.json').read_text())==[]
 assert len(list((p/'client-backups').glob('*.json')))==1
 assert all(x.stat().st_mode&0o777==0o600 for x in(p/'client-backups').glob('*.json'))
 try:m.validate([c,dict(c,id='another')]);raise AssertionError('Duplicate secret allowed')
 except ValueError:pass
 print('version checks, private backup, atomic update and duplicate-token checks passed')
`;
 const result = spawnSync('python3', ['-c', code], { encoding: 'utf8' });
 assert.equal(result.status, 0, result.stderr); assert.match(result.stdout, /checks passed/);
});

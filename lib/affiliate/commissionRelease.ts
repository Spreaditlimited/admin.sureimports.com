import 'server-only';
/** Release ownership moved to the guarded Sure Imports job. Never run a second unguarded writer. */
export async function releaseMatureAffiliateCommissions(_input?: {limit?:number;now?:Date}) {
  return {checked:0,released:0,skipped:0,notificationFailures:0,conversionIds:[] as string[],owner:'SURE_IMPORTS_AUTOMATIC_RELEASE'};
}

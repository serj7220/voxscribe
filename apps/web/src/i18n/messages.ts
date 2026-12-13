/**
 * The English UI strings — the one message catalogue (i18n-ready, no locale switcher yet).
 * `{name}` marks a parameter; `t()` checks the parameter names at compile time.
 *
 * Another language later = one more file typed `Record<MessageKey, string>` (same keys, same
 * parameters) and a way to pick it. Strings written before M7 Phase 6 still live in their
 * components until that phase moves them here.
 */
export const en = {
  'app.name': 'VoxScribe',
  'common.loading': 'Loading…',

  'nav.label': 'Main',
  'nav.transcribe': 'Transcribe',
  'nav.demo': 'Demo',
  'nav.history': 'History',
  'nav.admin': 'Admin',
  'nav.signIn': 'Sign in',

  'landing.title': 'Transcripts, translations and summaries of any recording',
  'landing.lead':
    'Upload a video or audio file — a meeting, a lecture, an interview — and get the text, a full translation or the key points in the language you need.',
  'landing.seeDemo': 'See a demo',
  'landing.signIn': 'Sign in',
  'landing.access': 'Access is by invitation for now. The demo needs no account.',
  'landing.howItWorks': 'How it works',
  'landing.step1.title': 'Upload',
  'landing.step1.text':
    'Audio or video, up to {minutes} minutes and {megabytes} MB. The audio is taken out of a video right in your browser.',
  'landing.step2.title': 'Transcribe',
  'landing.step2.text':
    'Speech recognition writes down what was said, in the spoken language — detected automatically.',
  'landing.step3.title': 'Translate or summarize',
  'landing.step3.text':
    'Get the full text in another language, or a short summary of the key points and decisions.',
  'landing.languages': 'Languages',
  'landing.languagesText': 'Spoken and output languages: {languages}.',
  'landing.privacy':
    'Your files are not stored: they are deleted as soon as processing ends. Results stay in the server’s memory for a short while and are never written to disk.',

  'demo.title': 'Demo',
  'demo.lead':
    'Real results of VoxScribe on public-domain recordings — processed once, shown here as they came out.',
  'demo.banner': 'Demo — sign in to process your own files.',
  'demo.bannerSignedIn': 'Demo — process your own file on the Transcribe page.',
  'demo.bannerNoAccess':
    'Demo — your account has no access yet. Ask for it to process your own files.',
  'demo.requestAccess': 'Request access',
  'demo.signIn': 'Sign in',
  'demo.transcribe': 'Go to Transcribe',
  'demo.all': 'All demos',
  'demo.recording': 'Recording',
  'demo.licence': 'Licence',
  'demo.duration': 'Length',
  'demo.listLabel': 'Demo examples',

  'result.autoLanguage': 'Auto-detected',
  'result.mode.transcript': 'Transcript · {source}',
  'result.mode.translation': 'Translation · {source} → {target}',
  'result.mode.summary': 'Summary · {source} → {target}',

  'history.title': 'History',
  'history.lead': 'Your last {limit} results.',
  'history.localNote': 'Stored only in this browser. Not on our servers.',
  'history.listLabel': 'Saved results',
  'history.empty': 'Nothing here yet. Results you get on the Transcribe page are kept here.',
  'history.goTranscribe': 'Go to Transcribe',
  'history.unavailable':
    'History is not available in this browser (private browsing or full storage). Your results still work — download or copy them before you leave the page.',
  'history.open': 'Open',
  'history.delete': 'Delete',
  'history.deleteLabel': 'Delete the result of {date}',
  'history.clear': 'Clear history',
  'history.clearTitle': 'Clear the history?',
  'history.clearText':
    'All {count} saved results are deleted from this browser. This cannot be undone.',
  'history.clearConfirm': 'Clear history',
  'history.cancel': 'Cancel',
  'history.cleared': 'History cleared.',
  'history.deleted': 'Result deleted.',
  'history.back': 'All results',
  'history.notFound': 'This result is no longer in your history.',
  'history.saved': 'Saved',
  'history.length': 'Length',

  'access.title': 'No access yet',
  'access.signedInAs':
    'You are signed in as {email}, but this account doesn’t have access to VoxScribe yet.',
  'access.ask': 'Ask for access — an admin reads every request.',
  'access.noteLabel': 'Anything the admin should know? (optional)',
  'access.notePlaceholder': 'E.g. who you are and what you would like to transcribe.',
  'access.noteCount': '{count} of {max} characters',
  'access.request': 'Request access',
  'access.sending': 'Sending…',
  'access.sentTitle': 'Request sent',
  'access.sentText':
    'Sent on {date}. You get access as soon as an admin approves it — this page checks again when you come back to it.',
  'access.checkAgain': 'Check again',
  'access.checking': 'Checking…',
  'access.stillWaiting': 'No access yet — the request is still waiting.',
  'access.rateLimited': 'You have sent several requests today. Please wait for an answer.',
  'access.otherAccount': 'Used another account before? Sign out and sign in with that one.',
  'access.signOut': 'Sign in with another account',

  'admin.requests.title': 'Pending requests',
  'admin.requests.count': '{count} pending',
  'admin.requests.empty': 'No pending requests.',
  'admin.requests.requested': 'Requested {date}',
  'admin.requests.noNote': 'No note.',
  'admin.requests.approve': 'Approve',
  'admin.requests.approveLabel': 'Approve {email}',
  'admin.requests.dismiss': 'Dismiss',
  'admin.requests.dismissLabel': 'Dismiss the request of {email}',
  'admin.requests.approved': '{email} has access now.',
  'admin.requests.dismissed': 'The request of {email} was dismissed.',
  'admin.requests.gone': 'This request was already handled.',
  'nav.adminPending': 'Admin, {count} pending access requests',

  'download.txt': 'Download the {what} as plain text',
  'download.md': 'Download the {what} as Markdown',

  'footer.label': 'Site',
  'footer.privacy': 'Privacy',
  'footer.terms': 'Terms',
  'footer.source': 'Source on GitHub',

  'theme.label': 'Theme',
  'theme.system': 'System',
  'theme.light': 'Light',
  'theme.dark': 'Dark',

  'upload.label': 'Audio or video file',
  'upload.dropHere': 'Drop an audio or video file here',
  'upload.dropNow': 'Drop the file to use it',
  'upload.or': 'or',
  'upload.choose': 'Choose a file',
  'upload.replace': 'Choose another file',
  'upload.clear': 'Remove',
  'upload.clearLabel': 'Remove {name}',
  'upload.formats':
    'MP3, WAV, M4A, OGG, FLAC, MP4, MOV, WebM, MKV — up to {megabytes} MB and {limit}.',
  'upload.size': 'Size',
  'upload.type': 'Type',
  'upload.duration': 'Length',
  'upload.durationReading': 'Reading…',
  'upload.durationUnknown': 'Unknown — checked on the server',
  'upload.kind.audio': '{format} audio',
  'upload.kind.video': '{format} video',

  'progress.label': 'Progress',
  'progress.elapsed': 'Elapsed {time}',
  'progress.finishedIn': 'Finished in {time}',
  'progress.cancel': 'Cancel',

  'error.tryAgain': 'Try again',
  'error.offline.title': 'Can’t reach VoxScribe',
  'error.unavailable.title': 'VoxScribe is updating',
  'error.busy.title': 'The server is busy',
  'error.quota.title': 'No minutes left today',
  'error.rateLimited.title': 'Too many jobs for now',
  'error.file.title': 'This file can’t be processed',
  'error.upstream.title': 'The transcription service is having trouble',
  'error.account.title': 'Sign-in problem',
  'error.generic.title': 'Something went wrong',
  'error.serviceUnavailable':
    'The server is restarting or briefly unavailable, usually for an update. Please try again in a minute.',
  'error.rateLimited.inAMinute':
    'You have started too many jobs in a short time. Please try again in a minute.',
  'error.rateLimited.inMinutes':
    'You have started too many jobs in a short time. Please try again in {minutes} minutes.',

  'apiStatus.loading': 'Checking API…',
  'apiStatus.ok': 'API ok · {build}',
  'apiStatus.error': 'API unavailable: {message}',
} as const;

export type Messages = typeof en;
export type MessageKey = keyof Messages;

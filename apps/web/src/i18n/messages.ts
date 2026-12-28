/**
 * The English UI strings — the one message catalogue (i18n-ready, no locale switcher yet).
 * `{name}` marks a parameter; `t()` checks the parameter names at compile time, `tRich()` puts
 * elements (a link) into a sentence.
 *
 * Another language later = one more file typed `Record<MessageKey, string>` (same keys, same
 * parameters) and a way to pick it. ESLint keeps text out of the components (`eslint.config.js`).
 */
export const en = {
  'app.name': 'VoxScribe',
  'common.loading': 'Loading…',
  'common.cancel': 'Cancel',

  'nav.label': 'Main',
  'nav.skip': 'Skip to content',
  'nav.transcribe': 'Transcribe',
  'nav.demo': 'Demo',
  'nav.history': 'History',
  'nav.admin': 'Admin',
  'nav.adminPending': 'Admin, {count} pending access requests',
  'nav.signIn': 'Sign in',

  // Landing page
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
  'landing.legal': 'Details in the {privacy} and the {terms}.',

  // Demo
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

  // Sign-in
  'login.title': 'Sign in to VoxScribe',
  'login.lead':
    'Transcripts, translations and summaries of your audio and video. Access is by invitation: use an account the owner of this VoxScribe has let in.',
  'login.loading': 'Loading sign-in options…',
  'login.providersFailed': 'Could not load the sign-in options. Please reload the page.',
  'login.noMethod': 'No sign-in method is configured on this server.',
  'login.signIn': 'Sign in',
  'login.signUp': 'Create account',
  'login.idpNote': 'You sign in on the secure page of {provider} and come back here.',
  'login.legal': 'By signing in you agree to the {terms} and {privacy}.',
  'login.legal.terms': 'Terms',
  'login.legal.privacy': 'Privacy Policy',
  'devLogin.title': 'Dev login — local development only',
  'devLogin.email': 'Email',
  'devLogin.emailInvalid': 'Enter a valid email.',
  'devLogin.name': 'Name',
  'devLogin.nameMissing': 'Enter a name.',
  'devLogin.submit': 'Sign in',
  'auth.checkFailed': 'Could not check whether you are signed in.',
  'auth.signOut': 'Sign out',
  'auth.signOutFailed': 'Could not sign out. Please try again.',
  'quota.today': 'Today: {remaining} of {limit} min left',

  'notFound.title': 'Page not found',
  'notFound.text': 'The page you are looking for doesn’t exist.',
  'notFound.home': 'Back to home',

  // Transcribe page
  'transcribe.lead':
    'Upload a video or audio file — get a transcript, a translation or a summary in any language.',
  'form.checkingFile': 'Checking the file…',
  'form.sourceLang': 'Spoken language',
  'form.summaryLang': 'Summary language',
  'form.translateInto': 'Translate into',
  'form.submit.transcript': 'Transcribe',
  'form.submit.translation': 'Translate',
  'form.submit.summary': 'Summarize',
  'mode.legend': 'What do you need?',
  'mode.transcript': 'Transcript',
  'mode.transcript.description': 'The text in the spoken language',
  'mode.translation': 'Translation',
  'mode.translation.description': 'The full text in another language',
  'mode.summary': 'Summary',
  'mode.summary.description': 'Key points in the language you choose',
  'language.auto': 'Detect automatically',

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
  'progress.cancelled': 'Cancelled. Nothing was kept.',
  'progress.waiting': 'waiting in queue',
  'progress.step.preparing': 'Preparing',
  'progress.step.browserExtract': 'Extracting audio',
  'progress.step.upload': 'Uploading',
  'progress.step.serverExtract': 'Extracting audio on the server',
  'progress.step.transcribing': 'Transcribing',
  'progress.step.translating': 'Translating',
  'progress.step.summarizing': 'Summarizing',
  'progress.step.done': 'Done',
  // Read after the step's name by screen readers; the icons are decorative.
  'progress.state.done': '(done)',
  'progress.state.active': '(in progress)',
  'progress.state.pending': '(not started)',

  // Results
  'result.autoLanguage': 'Auto-detected',
  'result.mode.transcript': 'Transcript · {source}',
  'result.mode.translation': 'Translation · {source} → {target}',
  'result.mode.summary': 'Summary · {source} → {target}',
  'result.heading': '{mode} · {language}',
  'result.seconds': '{seconds} s',
  'result.tokens': '{in} → {out} tokens',
  'result.noSpeech': 'No speech detected.',
  'result.originalTranscript': 'Original transcript',
  // What a copy or download button acts on: "Copy transcript", "Download the summary as …".
  'result.noun.transcript': 'transcript',
  'result.noun.translation': 'translation',
  'result.noun.summary': 'summary',
  'copy.idle': 'Copy',
  'copy.copied': 'Copied',
  'copy.failed': 'Copy failed',
  'copy.label': '{action} {what}',
  'download.txt': 'Download the {what} as plain text',
  'download.md': 'Download the {what} as Markdown',
  'summary.title': 'Summary',
  'summary.titleIn': 'Summary · {language}',
  'summary.action': 'Summarize',
  'summary.pending': 'Summarizing…',

  // History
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

  // No access yet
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

  // Admin page
  'admin.title': 'Admin',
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
  'admin.usage.loading': 'Loading usage…',
  'admin.usage.today': 'Today',
  'admin.usage.todayDay': '({day}, UTC)',
  'admin.usage.month': 'This month',
  'admin.usage.monthKey': '({month})',
  'admin.usage.jobs': 'Jobs',
  'admin.usage.minutes': 'Minutes',
  'admin.usage.cost': 'Estimated cost',
  'admin.usage.globalCap': 'Daily cap for everyone',
  'admin.usage.usedOf': '{used} of {limit}',
  'admin.usage.globalCapNote':
    'Live, running jobs included, and a job counts for the day it started — so it can differ a little from today’s minutes above.',
  'admin.usage.pricesNote':
    'Costs are estimates with prices as of {date} — check the providers’ Usage pages for the real bill.',
  'admin.usage.unpriced':
    '{count} record(s) this month use a model without a price and are left out.',
  'admin.usage.auditProblems':
    'Audit log problems: {writeFailures} record(s) could not be written since the server started, {malformedLines} unreadable line(s) in this month’s file. See the API log.',
  'admin.users.title': 'Users',
  'admin.users.loading': 'Loading users…',
  'admin.users.empty': 'Nobody has used VoxScribe this month yet.',
  'admin.users.caption': 'Usage per user in {month}',
  'admin.users.email': 'Email',
  'admin.users.today': 'Today',
  'admin.users.month': 'This month',
  'admin.users.jobs': 'Jobs (month)',
  'admin.users.cost': 'Cost (month)',
  'admin.users.lastJob': 'Last job',
  'admin.jobs.title': 'Recent jobs',
  'admin.jobs.status': 'Status',
  'admin.jobs.allStatuses': 'All',
  'admin.jobs.email': 'Email',
  'admin.jobs.emailInvalid': 'Enter a valid email address.',
  'admin.jobs.filter': 'Filter',
  'admin.jobs.loading': 'Loading jobs…',
  'admin.jobs.empty': 'No jobs match.',
  'admin.jobs.caption': 'Recent jobs, newest first',
  'admin.jobs.loadMore': 'Load more',
  'admin.jobs.col.time': 'Time',
  'admin.jobs.col.email': 'Email',
  'admin.jobs.col.mode': 'Mode',
  'admin.jobs.col.languages': 'Languages',
  'admin.jobs.col.duration': 'Duration',
  'admin.jobs.col.billed': 'Billed',
  'admin.jobs.col.models': 'Models',
  'admin.jobs.col.tokens': 'Tokens in / out',
  'admin.jobs.col.cost': 'Cost',
  'admin.jobs.col.status': 'Status',
  'admin.access.title': 'Access',
  'admin.access.loading': 'Loading access…',
  'admin.access.addLabel': 'Allow an email',
  'admin.access.addPlaceholder': 'name@example.com',
  'admin.access.add': 'Allow',
  'admin.access.added': '{email} can use VoxScribe now — no sign-in again needed.',
  'admin.access.addedBy': 'Added {date} by {email}',
  'admin.access.source.env': 'config',
  'admin.access.source.admin': 'admin',
  'admin.access.remove': 'Remove',
  'admin.access.removeLabel': 'Remove {email}',
  'admin.access.removeQuestion': 'Remove {email}?',
  'admin.access.staysByDomain': 'They stay allowed through the domain {domain} in the config.',
  'admin.access.confirmRemove': 'Confirm removal',
  'admin.access.empty': 'No emails are allowed one by one.',
  'admin.access.listLabel': 'Allowed emails',
  'admin.access.domains': 'Allowed domains (config)',
  'admin.access.noDomains': 'none',
  'admin.access.admins': 'Admins (config only)',

  // Legal pages
  'legal.updated': 'Last updated: {date}',
  'legal.privacy.title': 'Privacy notice',
  'legal.terms.title': 'Terms of use',
  'privacy.intro':
    'VoxScribe is a personal project run by Serhii Halkin. This page says in plain words what happens to your data when you use it.',
  'privacy.files.title': 'Your files and texts',
  'privacy.files.upload':
    'Uploaded files are not stored. The server keeps a file in a temporary folder only while it is processed and deletes it as soon as the job ends — whether it finished, failed or was cancelled. For a video, the audio is usually taken out right in your browser, so only the audio is uploaded.',
  'privacy.files.results':
    'Transcripts, translations and summaries are never written to disk on the server. A finished result stays in the server’s memory for about half an hour, so that you can still ask for a summary, and is then forgotten; a restart forgets it at once.',
  'privacy.processors.title': 'Who else processes data',
  'privacy.processors.intro':
    'To do its work, VoxScribe passes data to these services. Each handles it under its own terms:',
  'privacy.processors.openai':
    'OpenAI — turns the audio into text (transcription). Read its {policy}.',
  'privacy.processors.anthropic':
    'Anthropic — translates and summarizes the transcript (Claude). Read its {policy}.',
  'privacy.processors.auth0':
    'Auth0 by Okta — handles sign-in, including your password if you sign in with email and password. Read its {policy}.',
  'privacy.processors.google':
    'Google — only if you sign in with your Google account. Read its {policy}.',
  'privacy.processors.resend':
    'Resend — sends the sign-in emails, such as the link that confirms your email. Read its {policy}.',
  'privacy.processors.cloudflare':
    'Cloudflare — delivers the site to your browser (domain name, encryption, network). Read its {policy}.',
  'privacy.processors.policy': 'privacy policy',
  'privacy.account.title': 'Your account',
  'privacy.account.text':
    'After you sign in, VoxScribe learns your email address, your name and, if the sign-in service has one, your picture. Your email decides whether you have access and counts your daily minutes. If you request access, your email, your note and the date are kept until an admin approves or dismisses the request; an approved email stays on the access list until an admin removes it.',
  'privacy.audit.title': 'Usage log',
  'privacy.audit.text':
    'For every finished job VoxScribe writes one line into a usage log: your email, the time, the mode, the languages, the length of the recording, the minutes counted, the AI models used, the token counts, an estimated cost and the outcome. A summary request and a change of the access list are logged the same way. The log never contains file names, transcripts, results, prompts, IP addresses or cookies.',
  'privacy.audit.retention': 'Log files are deleted {months} months after the month they cover.',
  'privacy.audit.retentionUnknown':
    'Log files are deleted a fixed number of months after the month they cover.',
  'privacy.audit.access': 'Only the admins of this VoxScribe can read the log.',
  'privacy.logs.title': 'Server logs',
  'privacy.logs.text':
    'Like any web server, VoxScribe keeps technical logs to find errors and stop abuse: the time, the address requested, the result, your account’s internal id and your IP address. They never hold file names or texts, are rotated by size and overwritten, and are not shared with anyone. Limits on how often you can sign in or start jobs are counted in memory, by IP address and by account, and forgotten on a restart.',
  'privacy.browser.title': 'In your browser',
  'privacy.browser.history':
    'Your {history} of results is stored only in this browser (IndexedDB), never on the server, and holds no file names. You can delete it at any time.',
  'privacy.browser.historyLink': 'history',
  'privacy.browser.cookies':
    'VoxScribe sets one cookie for your session (encrypted, out of reach of scripts, valid for up to 7 days) and a short-lived one while you sign in. Your theme choice is kept in the browser’s local storage. There is no tracking and no analytics of any kind.',
  'privacy.contact.title': 'Questions',
  'privacy.contact.text': 'Questions about your data, or a request to delete it: write to {email}.',
  'terms.intro':
    'VoxScribe is a personal demo project, not a commercial service. By using it you accept these terms.',
  'terms.service.title': 'No guarantees',
  'terms.service.text':
    'The service is provided as it is, without any warranty. It may be slow, unavailable, changed or switched off at any time, and access may be withdrawn. Do not rely on it for anything important.',
  'terms.content.title': 'Your content',
  'terms.content.text':
    'Upload only recordings you have the right to process — your own, or ones whose owner and speakers agree. Do not upload anything illegal, or private recordings of other people without their consent. You keep all rights to your files and results.',
  'terms.fairUse.title': 'Fair use',
  'terms.fairUse.text':
    'Every account has a daily limit of minutes, and so does the whole service. Do not try to get around the limits, overload the service or use it for automated bulk processing.',
  'terms.results.title': 'Results',
  'terms.results.text':
    'Transcripts, translations and summaries are made by AI models and can contain mistakes. Check anything important against the recording.',
  'terms.privacy.title': 'Privacy',
  'terms.privacy.text': 'What happens to your data is described in the {privacy}.',
  'terms.contact.title': 'Contact',
  'terms.contact.text': 'Questions about these terms: {email}.',

  // Units
  'unit.kilobytes': '{value} KB',
  'unit.megabytes': '{value} MB',
  'unit.minutes': '{value} min',
  'admin.cost.unknown': 'unknown',

  // Footer, theme, API status
  'footer.label': 'Site',
  'footer.privacy': 'Privacy',
  'footer.terms': 'Terms',
  'footer.source': 'Source on GitHub',
  'theme.label': 'Theme',
  'theme.system': 'System',
  'theme.light': 'Light',
  'theme.dark': 'Dark',
  'apiStatus.loading': 'Checking API…',
  'apiStatus.ok': 'API ok · {build}',
  'apiStatus.error': 'API unavailable: {message}',

  // Error states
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
  'error.rateLimited.inAMinute':
    'You have started too many jobs in a short time. Please try again in a minute.',
  'error.rateLimited.inMinutes':
    'You have started too many jobs in a short time. Please try again in {minutes} minutes.',
  'error.fileTooLarge': 'The file is too large. The limit is {megabytes} MB.',
  'error.mediaTooLong': 'The recording is too long. The limit is {limit}.',
  'error.quota.resetUtc': 'Minutes reset at midnight UTC.',
  'error.quota.resetAt': 'Minutes reset at {time}.',
  'error.quota.tooLong':
    'This recording is {duration} min, and you have {remaining} min left today. {reset}',
  'error.quota.usedUp': 'You have used up your minutes for today. {reset}',

  // One message per API error code (`errorMessages.ts`); the codes with a limit or a time in
  // their text (file size, duration, quota) are built from the `error.*` entries above.
  'apiError.BAD_REQUEST': 'The upload could not be read. Please try again.',
  'apiError.VALIDATION_ERROR': 'Some of the options are invalid. Check the form and try again.',
  'apiError.FILE_REQUIRED': 'Please choose an audio or video file first.',
  'apiError.UNSUPPORTED_MEDIA_TYPE':
    'This file type is not supported. Choose an audio file (MP3, WAV, M4A, WebM, OGG, FLAC) or a video (MP4, MOV, WebM, MKV).',
  'apiError.EXTRACTION_FAILED': 'Could not read the audio from this file. It may be damaged.',
  'apiError.JOB_NOT_FOUND': 'This job no longer exists. Please upload the file again.',
  'apiError.JOB_QUEUE_FULL': 'The server is busy right now. Please try again in a few minutes.',
  // A deploy: a new job is refused, or a running one was cut off by it.
  'apiError.SERVER_RESTARTING':
    'VoxScribe is restarting for an update. Please upload the file again in a minute.',
  'apiError.JOB_CANCELLED': 'The job was cancelled.',
  'apiError.MEDIA_REJECTED':
    'The transcription service could not process this recording. Try another file or format.',
  'apiError.SUMMARY_NOT_AVAILABLE': 'A summary is not available for this result.',
  'apiError.UNAUTHENTICATED': 'Your session has expired. Please sign in again.',
  'apiError.NOT_ALLOWED': 'Your account does not have access to VoxScribe.',
  'apiError.ACCESS_MANAGED_IN_CONFIG':
    'This email is managed in the server configuration and can only be changed there.',
  'apiError.CSRF_REJECTED':
    'The request was blocked for security reasons. Reload the page and try again.',
  'apiError.RATE_LIMITED': 'Too many requests. Please wait a moment and try again.',
  'apiError.AUTH_FAILED': 'Sign-in failed. Please try again.',
  // No IdP name: swapping the IdP must not need a code change.
  'apiError.EMAIL_NOT_VERIFIED':
    'Confirm your email first: open the link in the verification email we sent you, then sign in again.',
  'apiError.UPSTREAM_ERROR':
    'The transcription service is having trouble. Please try again in a few minutes.',
  'apiError.UPSTREAM_TIMEOUT': 'Transcription took too long. Try a shorter recording.',
  'apiError.NOT_FOUND': 'Something went wrong. Please try again.',
  'apiError.INTERNAL_ERROR': 'Something went wrong on our side. Please try again.',
  'apiError.HTTP_ERROR': 'Something went wrong. Please try again.',
  'apiError.INVALID_RESPONSE': 'The server sent an unexpected response. Please try again.',
  'apiError.NETWORK_ERROR': 'Could not reach the server. Check your connection and try again.',
  'apiError.SERVICE_UNAVAILABLE':
    'The server is restarting or briefly unavailable, usually for an update. Please try again in a minute.',
  // The summary is a request on a finished result: a few codes mean something else there.
  'summaryError.JOB_NOT_FOUND':
    'This result is no longer on the server — results are kept for a limited time. Upload the file again to get a summary.',
  'summaryError.UPSTREAM_ERROR':
    'The summary service is having trouble. Please try again in a few minutes.',
  'summaryError.UPSTREAM_TIMEOUT': 'The summary took too long. Please try again.',
} as const;

export type Messages = typeof en;
export type MessageKey = keyof Messages;

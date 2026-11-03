/**
 * PlanProposal.gs - Run Alcester: builds an AI planning prompt from one athlete sheet and
 * imports the AI's reply into two review tabs. Used by the coach only.
 *
 * This file is a copy of the script deployed in Google. Editing it here changes nothing live.
 *
 * ---------------------------------------------------------------------------
 * DEPLOYMENT (by hand, signed in as runalcester@gmail.com)
 * ---------------------------------------------------------------------------
 * 1. Go to script.google.com and create a NEW standalone project (not Plan Intake, and not
 *    Extensions > Apps Script from inside the template). Name it "Plan Proposal".
 * 2. Files in the project:
 *      Code.gs                 paste apps-script/PlanProposal.gs
 *      PlanProposal.html       + > HTML, name it PlanProposal, paste apps-script/PlanProposal.html
 *      PlanProposalPrompt.html + > HTML, name it PlanProposalPrompt, paste the whole of
 *                              apps-script/PlanProposalPrompt.txt (Apps Script has no .txt files;
 *                              the script reads it back as plain text)
 *      PlanExplainPrompt.html  + > HTML, name it PlanExplainPrompt, paste the whole of
 *                              apps-script/PlanExplainPrompt.txt (for "Explain my plan")
 * 3. Project Settings (gear icon):
 *    - Time zone: (GMT+00:00) London
 *    - Script Properties: FOLDER_ID = the athlete sheets folder (the same value as in Plan Intake)
 * 4. Run the function `authorise` once from the editor and accept the permissions.
 *    It also creates the "PlanProposal Log" sheet in the folder.
 * 5. Deploy > New deployment > type "Web app":
 *        Execute as:     Me (runalcester@gmail.com)
 *        Who has access: Only myself
 *    Bookmark the web app URL (ends in /exec). Keep it in the bookmark, not in this file.
 * 6. After any later code change: Deploy > Manage deployments > edit > Version: New version.
 *
 * Optional: run `testValidator` from the editor. It checks the reply validator against good and
 * bad sample replies made up in code (no athlete data) and writes the results to the log.
 *
 * ---------------------------------------------------------------------------
 * WHAT IT READS AND WRITES
 * ---------------------------------------------------------------------------
 * Reads only: the "AI copy" tab, fixed result cells on the "Paces" tab, the "Lists" tab and the
 * "Brief" tab (the coach's sections and plan settings, template v8 or later). Never the Athlete tab.
 * The proposal prompt never reads the Plan tab; "Explain my plan" reads its week, start date, phase,
 * day and Locked cells (never the notes or coach notes), and writes only U (note for athlete) and W
 * (rationale) of unlocked weeks, plus the AI rationale and Athlete summary tabs (columns B and C). Plan Intake writes a link on each sheet's Brief tab that opens this page with
 * the sheet already filled in (?sheet=<id>).
 * Writes only: the "AI proposal", "AI rationale" and "Athlete summary" tabs of the athlete sheet,
 * and the "PlanProposal Log" sheet in the athlete folder. In the Athlete summary tab, the coach's
 * column C is only filled where it is empty, so re-importing never overwrites it.
 * The Plan tab is written only by "Accept into Plan", which the coach runs and confirms: it writes
 * C:K (phase, 7, days) and U:W (notes, rationale) in rows 10 to 33, never a row marked Locked in
 * column S, and never column B, O to T or the helper columns.
 * "Publish" reads only the Athlete view tab (displayed values) and the Athlete summary tab (column C),
 * copies the athlete plan template (ATHLETE_TEMPLATE_ID) into PUBLISHED_FOLDER_ID, fills it with
 * values, shares it as "anyone with the link can view" and saves a PDF next to it. Republishing
 * updates the same file. It writes nothing to the athlete's working sheet.
 * No AI service is called. There is no API key and no secret.
 * The log holds time, sheet ID, action, prompt version and a result code. Never answers or reply text.
 */

var TAB_AI_COPY = 'AI copy';
var TAB_PACES = 'Paces';
var TAB_LISTS = 'Lists';
var TAB_BRIEF = 'Brief';
var TAB_PROPOSAL = 'AI proposal';
var TAB_RATIONALE = 'AI rationale';
var TAB_SUMMARY = 'Athlete summary';
var TAB_PLAN = 'Plan';
var PLAN_FIRST_ROW = 10;
var PLAN_LAST_ROW = 33;
var ACCEPT_KEY_PREFIX = 'accept_';
var PUBLISH_KEY_PREFIX = 'publish_';
var TAB_VIEW = 'Athlete view';
var VIEW_FIRST_WEEK_ROW = 15;
var VIEW_LAST_WEEK_ROW = 38;
var LOG_SHEET_NAME = 'PlanProposal Log';
var PROMPT_FILE = 'PlanProposalPrompt';
var EXPLAIN_FILE = 'PlanExplainPrompt';
var EXPLAIN_KEY_PREFIX = 'explain_';
var BUILD_KEY_PREFIX = 'build_';

// Labels as they appear in column A of the AI copy tab (the template's Athlete tab labels)
var LABEL_RACE_DATE = 'Goal race date';
var LABEL_UNITS = 'Preferred units (km or miles)';
var LABEL_TIME_WEEKDAY = 'Time available per session: weekday (minutes)';
var LABEL_TIME_WEEKEND = 'Time available per session: weekend (minutes)';
var LABEL_DAYS_AVAILABLE = 'Days available to train';
var LABEL_FIXED_REST = 'Fixed rest days';
var LABEL_VOLUME = 'Current weekly volume (km or miles)';
var LABEL_RUNS = 'Runs per week';
var RETURN_PATTERN = /\b(not\s+(been\s+)?running|unable\s+to\s+run|return(ing)?\s+to\s+running|couch\s+to\s+5k|run\s*\/\s*walk|walk\s+breaks?|minutes?\s+walk)\b/i;
var PRONOUN_PATTERN = /\b(she|her|hers|he|him|his)\b/gi;
var HOLIDAY_FROM = /^Holiday or travel (\d+): from \(date\)$/;
var MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Lists tab headers (row 3 of the template)
var LIST_TOKENS = 'Session token';
var LIST_PHASES = 'Phase';
var LIST_UNITS = 'Units';

var MAX_WEEKS = 26;
var HARD_TEXT_CAP = 600;
var MAX_LIST_ITEMS = 20;
var DAY_STRING_CAP = 30;
var MAX_SESSION_KM = 45;
var MAX_SESSION_MIN = 240;
var MAX_REPS = 40;
var KM_PER_MILE = 1.609344;
var GOAL_VIEWS = ['achievable', 'aggressive', 'needs_discussion'];
var DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
var DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
var B_RACE_TOKEN = 'BRace';
var B_RACE_APPROACHES = ['milestone', 'controlled'];
var TIME_PATTERN = /^(\d{1,2}:[0-5]\d:[0-5]\d|\d{1,2}:[0-5]\d)$/;

// Word limits from the prompt's output shape (v3)
var WORD_LIMITS = {
  follows_brief: 80, goal_view_reason: 60, phase_rationale: 60, short: 40, answer: 60,
  note_for_athlete: 40, coach_note: 40, rationale: 60,
  summary_intro: 80, summary_goal: 60, summary_phase: 40, summary_paces: 60, summary_point: 25
};
var MAX_KEY_POINTS = 5;

// Athlete summary tab rows (column A labels). Publish reads column C by these labels.
var SUMMARY_ROWS = ['About your plan', 'Your goal', 'How the plan is built', 'Using your paces', 'Key points', 'A note from your coach'];

// Brief tab (template v8): sections found by their exact column A text. A section with a
// defaultText may be left to the AI; the others are Coach specifies or None.
var MODE_COACH = 'Coach specifies';
var MODE_AI = 'AI chooses';
var MODE_NONE = 'None';
var BRIEF_SECTIONS = [
  { name: 'Key insight and main risk', defaultText: 'Work out the one thing that should shape this plan, and the main risk.' },
  { name: 'Reality check on the goal', defaultText: 'Say whether the goal looks achievable, aggressive or needs discussion, and why.' },
  { name: 'Phase structure', defaultText: 'Default: 7-day weeks; Base, Build, Peak, Taper, Race; follow the load strategy in the plan settings.' },
  { name: 'How to apply the paces', defaultText: 'Default: use the paces as calculated, starting at the slow end of each range.' },
  { name: 'Training adjustments from health' },
  { name: 'Firm rules' },
  { name: 'Questions for the AI' },
  // Template v8.2. Optional: older sheets have no row. Left out of the prompt when it is AI chooses
  // and the runner listed no B races, so the AI is not asked to choose about nothing.
  { name: 'B races', optional: true,
    defaultText: 'Follow the runner\'s choice for each B race: "Race it" is a milestone, "Run it as training" is controlled, "Coach to advise" is controlled.' }
];
var B_RACES_SECTION = 'B races';

// Template v8.3: the Brief's Plan type setting. Each type gives the AI its own rules (inserted in the
// prompt) and the checker its limits. Run days are any running session; quality is Tempo or Interval.
var RUN_TOKENS = ['Easy', 'Steady', 'Tempo', 'Interval', 'Long', 'Race', 'BRace'];
var QUALITY_TOKENS = ['Tempo', 'Interval'];
var COMPLIANCE_STATUSES = ['followed', 'departed'];
var PLAN_TYPES = {
  'Run/Walk': {
    rules: 'For a runner returning from a break or new to running. Use only Easy runs: run/walk (for example Easy 6x3min walk 1min) ' +
      'until the runner is ready for continuous running (for example Easy 20min). No Long, Steady, Tempo or Interval. Use Strength, ' +
      'Cross and Rest as needed. At most 3 run days a week, and never two run days in a row, Sunday to Monday included. Write every run ' +
      'as a duration, whatever the primary metric. Start week 1 small. Progress the longest continuous run and the total running time ' +
      'step by step: lengthen the runs and shorten or drop the walks over the weeks, within the coach\'s limits. No taper: keep the race week light.',
    tokens: ['Easy', 'Strength', 'Cross', 'Rest', 'Race', 'BRace'],
    maxRunDays: 3,
    noBackToBackRuns: true
  },
  'Foundation': {
    rules: 'For a runner who runs continuously but with little structure or low volume. Weeks 1 to 3: Easy, Steady and Long runs only. ' +
      'From week 4, at most one Tempo or Interval session a week. Raise weekly volume by no more than about 10 percent a week. ' +
      'Keep the long run to about a third of the week or less.',
    maxQuality: 1,
    qualityFromWeek: 4
  },
  'Development': {
    rules: 'For a regular runner who wants to improve. At most two Tempo or Interval sessions a week, never on consecutive days. ' +
      'Follow the load strategy. Keep the long run to about 30 percent of the week.',
    maxQuality: 2,
    noBackToBackQuality: true
  },
  'Performance': {
    rules: 'For an experienced runner with a time goal. At most two Tempo or Interval sessions a week, never on consecutive days. ' +
      'Quality may also sit inside the long run: write the day as Long and describe the quality part in the coach note and the note ' +
      'for the athlete. Follow the load strategy, with clear peak weeks before the taper.',
    maxQuality: 2,
    noBackToBackQuality: true
  }
};
var HEALTH_SECTION = 'Training adjustments from health';
var QUESTIONS_SECTION = 'Questions for the AI';
var SETTING = {
  start: 'First week starts',
  metric: 'Primary metric',
  load: 'Load strategy',
  cut: 'Down-week cut',
  warmup: 'Warm-up and cool-down (minutes each)',
  planType: 'Plan type'
};

// WP section 4.6. Whole words, ignoring case.
var HEALTH_WORDS = [
  'injury', 'injured', 'pain', 'painful', 'sore', 'medical', 'doctor', 'GP', 'physio', 'surgery', 'operation',
  'tight', 'strain', 'sprain', 'adductor', 'hamstring', 'calf', 'knee', 'achilles', 'shin', 'groin', 'hip',
  'stress fracture', 'asthma', 'heart', 'medication', 'pregnant', 'pregnancy', 'illness', 'ill', 'infection',
  'diabetes', 'anxiety', 'depression',
  // v6: return-to-run and older athletes. "back" alone would catch "welcome back".
  'joint', 'joints', 'arthritis', 'ligament', 'tendon', 'cartilage', 'back pain', 'bad back', 'menopause', 'osteoporosis'
];
var HEALTH_PATTERN = new RegExp('\\b(' + HEALTH_WORDS.map(function (w) { return w.replace(/ /g, '\\s+'); }).join('|') + ')\\b', 'i');
var EMAIL_PATTERN = /[^\s@]+@[^\s@]+\.[^\s@]+/;
var PHONE_PATTERN = /(\+44\s?\(?0?\)?\s?|\b0)\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,4}\b/;

// Session quantity after the token (this package's own table, decision 14)
var QUANTITY_PATTERN = /^(\d+(?:\.\d+)?)(km|mi|min)$|^(\d+)x(\d+(?:\.\d+)?)(min|m)$/;

// ---------------------------------------------------------------------------
// Web app
// ---------------------------------------------------------------------------

function doGet(e) {
  var template = HtmlService.createTemplateFromFile('PlanProposal');
  var sheet = String((e && e.parameter && e.parameter.sheet) || '');
  template.sheet = /^[a-zA-Z0-9_-]{20,}$/.test(sheet) ? sheet : '';
  return template.evaluate()
    .setTitle('Plan Proposal')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Run once from the editor to grant permissions and create the Log sheet. */
function authorise() {
  if (!folderId_()) {
    throw new Error('Missing Script Property: FOLDER_ID');
  }
  readPromptTemplate_();
  getLogSheet_();
  Logger.log('Authorised.');
}

/**
 * Step 1. input: { sheet: link or ID }
 * Returns { ok, prompt, filled, notes, warnings } or { ok: false, errors }.
 */
function buildPrompt(input) {
  var template = readPromptTemplate_();
  var version = promptVersion_(template);
  var sheetId = '';
  try {
    sheetId = parseSheetId_(input && input.sheet);
    var ss = openAthleteSheet_(sheetId);

    var aiCopy = readAiCopy_(ss);
    var brief = readBrief_(ss, aiCopy);
    var window = readWindow_(aiCopy, brief);
    var paces = readPaces_(ss);

    var prompt = template
      .split('{{AI_COPY_TABLE}}').join(aiCopy.lines.join('\n'))
      .split('{{PACES_BLOCK}}').join(paces.join('\n'))
      .split('{{PLAN_START}}').join(formatLongDate_(window.planStart))
      .split('{{RACE_DATE}}').join(formatLongDate_(window.raceDate))
      .split('{{WEEKS_TO_RETURN}}').join(String(window.weeks))
      .split('{{UNITS}}').join(window.units === 'mile' ? 'miles (write distances with "mi")' : 'km')
      .split('{{COACH_BRIEF}}').join(brief.text)
      .split('{{PLAN_TYPE_RULES}}').join(brief.planType
        ? 'Plan type: ' + brief.planType + '. ' + PLAN_TYPES[brief.planType].rules
        : 'No plan type is set. Use the general rules below.')
      .split('{{RACE_WEEKDAY}}').join(DAY_NAMES[dayIndex_(window.raceDate)])
      .split('{{RACE_POSITION}}').join(String(dayIndex_(window.raceDate) + 1))
      .split('{{WEEK_DATES}}').join(weekDates_(window.planStart, window.weeks));

    // The import checks the reply against what this prompt asked for
    PropertiesService.getScriptProperties().setProperty(BUILD_KEY_PREFIX + sheetId, JSON.stringify({
      planStart: isoDate_(window.planStart),
      raceDate: isoDate_(window.raceDate),
      weeks: window.weeks,
      units: window.units,
      aiSections: brief.aiSections,
      questions: brief.questions.length,
      warmup: brief.warmup,
      planType: brief.planType,
      coachSections: brief.coachSections,
      version: version,
      builtAt: new Date().toISOString()
    }));

    var notes = brief.notes.slice();
    notes.push('Weeks asked for: ' + window.weeks + ' (' + isoDate_(window.planStart) + ' to the week of ' + isoDate_(window.raceDate) + ').');
    notes.push('Left to the AI: ' + (brief.aiSections.join(', ') || 'nothing') + '.');

    log_(sheetId, 'prompt', version, 'ok');
    return {
      ok: true,
      prompt: prompt,
      filled: [TAB_AI_COPY + ' tab', TAB_PACES + ' tab', TAB_LISTS + ' tab', TAB_BRIEF + ' tab'],
      notes: notes,
      warnings: startWarnings_(window.planStart, new Date())
        .concat(promptWarnings_(aiCopy.rows, brief.sections))
        .concat(answerWarnings_(aiCopy))
        .concat(briefClashWarnings_(aiCopy, brief))
    };
  } catch (err) {
    return failure_(err, sheetId, 'prompt', version);
  }
}

/**
 * Step 2. input: { sheet: link or ID, reply: the AI's reply }
 * Returns { ok, summary } or { ok: false, errors }. Nothing is written unless every check passes.
 */
function importProposal(input) {
  var version = promptVersion_(readPromptTemplate_());
  var sheetId = '';
  try {
    sheetId = parseSheetId_(input && input.sheet);
    var ss = openAthleteSheet_(sheetId);
    var lists = readLists_(ss);
    var expected = expectedWindow_(ss, sheetId);

    var parsed = parseReply_(input && input.reply);
    if (parsed.error) {
      log_(sheetId, 'import', version, 'invalid_json');
      return { ok: false, errors: [parsed.error] };
    }

    var result = validateReply_(parsed.data, {
      tokens: lists.tokens,
      phases: lists.phases,
      weeksExpected: expected.weeks,
      briefSections: BRIEF_SECTIONS.map(function (b) { return b.name; }),
      aiSections: expected.aiSections,
      questionsCount: expected.questions,
      units: expected.units,
      raceDay: dayIndex_(parseDate_(expected.raceDate)),
      planType: expected.planType,
      coachSections: expected.coachSections
    });
    if (result.errors.length) {
      log_(sheetId, 'import', version, 'invalid');
      return { ok: false, errors: result.errors };
    }

    var warnings = planWarnings_(result.clean.weeks, readAiCopy_(ss), parseDate_(expected.planStart), expected.warmup)
      .concat(pronounWarnings_(parsed.data));
    var stamp = Utilities.formatDate(new Date(), 'Europe/London', 'd MMM yyyy HH:mm');
    writeProposalTab_(ss, result.clean, version, stamp, expected);
    writeRationaleTab_(ss, result.clean, version, stamp);
    var summaryKept = writeSummaryTab_(ss, result.clean.athleteSummary, version, stamp);

    log_(sheetId, 'import', version, 'ok');
    return {
      ok: true,
      summary: {
        tabs: [TAB_PROPOSAL, TAB_RATIONALE, TAB_SUMMARY],
        summaryKept: summaryKept,
        weeks: result.clean.weeks.length,
        departures: result.clean.plan.departures.length,
        goalView: result.clean.plan.goal_view,
        assumptions: result.clean.plan.assumptions.length,
        answers: result.clean.plan.answers_to_questions.length,
        bRaces: result.clean.plan.b_races.length,
        warnings: warnings,
        planType: expected.planType || '',
        expectedFrom: expected.source
      }
    };
  } catch (err) {
    return failure_(err, sheetId, 'import', version);
  }
}

/**
 * Step 3. input: { sheet: link or ID, confirm: true once the coach has seen the preview }
 * Copies the AI proposal into the Plan tab. If the Plan already has sessions and confirm is not set,
 * returns { ok, needsConfirm, preview } and writes nothing.
 * Returns { ok, written, locked, cleared, edited } after writing.
 */
function acceptProposal(input) {
  var version = promptVersion_(readPromptTemplate_());
  var sheetId = '';
  try {
    sheetId = parseSheetId_(input && input.sheet);
    var ss = openAthleteSheet_(sheetId);
    var proposal = readProposal_(ss);
    var plan = ss.getSheetByName(TAB_PLAN);
    if (!plan) throw new UserError_('This sheet has no "' + TAB_PLAN + '" tab.', 'no_plan');
    checkPlanLayout_(plan);

    var rows = PLAN_LAST_ROW - PLAN_FIRST_ROW + 1;
    if (proposal.length > rows) {
      throw new UserError_('The proposal has ' + proposal.length + ' weeks but the Plan tab has room for ' + rows + '.', 'too_many_weeks');
    }
    var weeksNow = weeksFromSheet_(ss);
    if (weeksNow !== proposal.length) {
      throw new UserError_('The proposal has ' + proposal.length + ' weeks, but the Brief start date and the race date now give ' + weeksNow +
        '. Build the prompt and import again before accepting.', 'weeks_changed');
    }

    var sessions = plan.getRange(PLAN_FIRST_ROW, 3, rows, 9).getValues(); // C:K
    var notes = plan.getRange(PLAN_FIRST_ROW, 21, rows, 3).getValues();   // U:W
    var locks = plan.getRange(PLAN_FIRST_ROW, 19, rows, 1).getDisplayValues(); // S
    var props = PropertiesService.getScriptProperties();
    var saved = props.getProperty(ACCEPT_KEY_PREFIX + sheetId);
    var snapshot = saved ? JSON.parse(saved) : null;

    var locked = [];
    var replace = [];
    var edited = [];
    var clear = [];
    for (var i = 0; i < rows; i++) {
      var isLocked = /^yes$/i.test(String(locks[i][0]).trim());
      var content = rowHasContent_(sessions[i], notes[i]);
      if (i < proposal.length) {
        if (isLocked) { locked.push(i + 1); continue; }
        if (content) {
          replace.push(i + 1);
          if (!snapshot || snapshot[i] !== rowHash_(sessions[i], notes[i])) edited.push(i + 1);
        }
      } else if (content) {
        if (isLocked) locked.push(i + 1);
        else clear.push(i + 1);
      }
    }

    if (!(input && input.confirm) && (replace.length || clear.length)) {
      return {
        ok: true,
        needsConfirm: true,
        preview: { weeks: proposal.length, replace: replace, edited: edited, locked: locked, clear: clear }
      };
    }

    var newSnapshot = [];
    var written = 0;
    for (var r = 0; r < rows; r++) {
      newSnapshot.push(snapshot && snapshot[r] !== undefined ? snapshot[r] : null);
      var row = PLAN_FIRST_ROW + r;
      if (locked.indexOf(r + 1) !== -1) continue;
      if (r < proposal.length) {
        var w = proposal[r];
        var c = [w.phase, 7].concat(w.days).map(guardValue_);
        var u = [w.note, w.coach, w.rationale].map(guardValue_);
        plan.getRange(row, 3).setNumberFormat('@');
        plan.getRange(row, 5, 1, 7).setNumberFormat('@');
        plan.getRange(row, 21, 1, 3).setNumberFormat('@');
        plan.getRange(row, 3, 1, 9).setValues([c]);
        plan.getRange(row, 21, 1, 3).setValues([u]);
        newSnapshot[r] = rowHash_(c, u);
        written++;
      } else if (clear.indexOf(r + 1) !== -1) {
        plan.getRange(row, 3).setValue('');            // C: phase (D keeps its 7)
        plan.getRange(row, 5, 1, 7).setValues([['', '', '', '', '', '', '']]); // E:K
        plan.getRange(row, 21, 1, 3).setValues([['', '', '']]);               // U:W
        newSnapshot[r] = null;
      }
    }
    props.setProperty(ACCEPT_KEY_PREFIX + sheetId, JSON.stringify(newSnapshot));
    SpreadsheetApp.flush();

    log_(sheetId, 'accept', version, 'ok');
    return { ok: true, written: written, locked: locked, cleared: clear, edited: edited };
  } catch (err) {
    return failure_(err, sheetId, 'accept', version);
  }
}

/**
 * Step 4. input: { sheet: link or ID }
 * Builds (or updates) the athlete's published plan from the Athlete view and the Athlete summary.
 * Returns { ok, url, pdfUrl, name, weeks, sections, first } or { ok: false, errors }.
 */
function publishPlan(input) {
  var version = promptVersion_(readPromptTemplate_());
  var sheetId = '';
  try {
    sheetId = parseSheetId_(input && input.sheet);
    var ss = openAthleteSheet_(sheetId);
    var props = PropertiesService.getScriptProperties();
    var templateId = String(props.getProperty('ATHLETE_TEMPLATE_ID') || '').trim();
    var publishedFolderId = String(props.getProperty('PUBLISHED_FOLDER_ID') || '').trim().replace(/^.*folders\//, '');
    if (!templateId) throw new UserError_('ATHLETE_TEMPLATE_ID is not set. Run BuildAthleteTemplate first.', 'no_template');
    if (!publishedFolderId) throw new UserError_('PUBLISHED_FOLDER_ID is not set in Script Properties.', 'no_published_folder');
    if (publishedFolderId === folderId_()) {
      throw new UserError_('PUBLISHED_FOLDER_ID is the private athlete folder. It must be a different folder.', 'same_folder');
    }

    var view = readAthleteView_(ss);
    var summary = readAthleteSummary_(ss);

    // Athlete-facing text must not carry health words or contact details
    // Contact details are always refused. Health words may be the coach's own wording, so they need a confirmation.
    var problems = [];
    var healthHits = [];
    var check = function (where, text) {
      var hit = HEALTH_PATTERN.exec(text);
      if (hit) healthHits.push(where + ' contains the health word "' + hit[1] + '".');
      if (EMAIL_PATTERN.test(text)) problems.push(where + ' contains what looks like an email address.');
      if (PHONE_PATTERN.test(text)) problems.push(where + ' contains what looks like a phone number.');
    };
    summary.forEach(function (row) { check('Athlete summary "' + row.label + '"', row.text); });
    view.weeks.forEach(function (w) { check('Plan week ' + w.cells[0] + ' note for athlete', w.cells[11]); });
    check('Athlete view note', view.note);
    if (problems.length) {
      throw new UserError_(problems.join(' '), 'publish_blocked', problems.concat(['Edit the wording, then publish again. Nothing was published.']));
    }
    if (healthHits.length && !(input && input.confirmHealth === true)) {
      log_(sheetId, 'publish', version, 'needs_confirm');
      return { ok: false, needsConfirm: true, problems: healthHits };
    }

    var name = cleanFileName_(view.athlete + ' - ' + (view.race || 'Race') + ' - Training plan');
    var folder = DriveApp.getFolderById(publishedFolderId);
    var saved = props.getProperty(PUBLISH_KEY_PREFIX + sheetId);
    var record = saved ? JSON.parse(saved) : {};
    var file = existingFile_(record.fileId);
    var first = !file;
    if (first) file = DriveApp.getFileById(templateId).makeCopy(name, folder);
    else if (file.getName() !== name) file.setName(name);

    fillPublished_(SpreadsheetApp.openById(file.getId()), view, summary);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    SpreadsheetApp.flush();

    // A fresh PDF of the published copy (never the working sheet), replacing the last one
    var oldPdf = existingFile_(record.pdfId);
    var pdf = folder.createFile(file.getAs(MimeType.PDF).setName(name + '.pdf'));
    if (oldPdf) oldPdf.setTrashed(true);

    props.setProperty(PUBLISH_KEY_PREFIX + sheetId, JSON.stringify({
      fileId: file.getId(), pdfId: pdf.getId(), publishedAt: new Date().toISOString(), sentAt: record.sentAt || ''
    }));
    log_(sheetId, 'publish', version, first ? 'ok_new' : 'ok_update');
    return {
      ok: true, first: first, name: name, url: file.getUrl(), pdfUrl: pdf.getUrl(),
      weeks: view.weeks.length, sections: summary.length
    };
  } catch (err) {
    return failure_(err, sheetId, 'publish', version);
  }
}

/** Header, paces, note and weeks from the Athlete view tab, as displayed. */
function readAthleteView_(ss) {
  var sheet = ss.getSheetByName(TAB_VIEW);
  if (!sheet) throw new UserError_('This sheet has no "' + TAB_VIEW + '" tab.', 'no_view');
  var v = sheet.getRange(1, 1, VIEW_LAST_WEEK_ROW, 15).getDisplayValues();
  if (String(v[13][0]).trim() !== 'Week' || String(v[13][13]).trim() !== 'Weekly total') {
    throw new UserError_('The "' + TAB_VIEW + '" tab is not in the template layout.', 'view_layout');
  }

  var athlete = String(v[1][0]).trim();
  if (!athlete) throw new UserError_('The "' + TAB_VIEW + '" tab has no athlete name.', 'view_no_name');
  var raceLine = String(v[2][0]).trim();
  var m = /^(.*?)(?: on (\S+))?(?: \| target (.*))?$/.exec(raceLine);

  var paces = [];
  for (var r = 5; r <= 8; r++) paces.push([String(v[r][1]).trim(), String(v[r][3]).trim(), String(v[r][4]).trim()]);

  var weeks = [];
  for (var w = VIEW_FIRST_WEEK_ROW - 1; w < VIEW_LAST_WEEK_ROW; w++) {
    var row = v[w];
    if (String(row[0]).trim() === '') continue;
    if ([10, 11, 12].some(function (c) { return String(row[c]).trim() !== ''; })) {
      throw new UserError_('Week ' + row[0] + ' uses days 8 to 10. The athlete plan supports 7-day weeks only.', 'long_microcycle');
    }
    weeks.push({ cells: [row[0], row[1], row[2], row[3], row[4], row[5], row[6], row[7], row[8], row[9], row[13], row[14]].map(function (x) { return String(x).trim(); }) });
  }
  if (weeks.length === 0) {
    throw new UserError_('The "' + TAB_VIEW + '" tab has no weeks. Accept the proposal into the Plan tab first, and check Brief "First week starts".', 'view_empty');
  }

  return {
    athlete: athlete,
    race: m && m[1] ? m[1].trim() : raceLine,
    raceDate: m && m[2] ? niceDate_(m[2]) : '',
    target: m && m[3] ? m[3].trim() : '',
    paces: paces,
    note: String(v[9][1]).trim(),
    weeks: weeks
  };
}

// ---------------------------------------------------------------------------
// Explain my plan (SPEC-PlanProposal-v6.md, section 7): the AI rewrites the notes, rationale and
// athlete summary to match the coach's edited Plan tab. It never sees or changes the coach notes,
// and the reply may not contain sessions.
// ---------------------------------------------------------------------------

/**
 * Step 3b. input: { sheet }. Builds the explain prompt from the Plan tab (weeks, start dates, phases,
 * day cells) plus the AI copy, paces and Brief. Returns { ok, prompt, notes, warnings }.
 */
function buildExplainPrompt(input) {
  var template = readExplainTemplate_();
  var version = promptVersion_(template);
  var sheetId = '';
  try {
    if (!template) throw new UserError_('The Plan Proposal project has no "' + EXPLAIN_FILE + '" file. Add it and redeploy.', 'no_explain_file');
    sheetId = parseSheetId_(input && input.sheet);
    var ss = openAthleteSheet_(sheetId);
    var aiCopy = readAiCopy_(ss);
    var brief = readBrief_(ss, aiCopy);
    var window = readWindow_(aiCopy, brief);
    var paces = readPaces_(ss);
    var coachPlan = readCoachPlan_(ss);

    var prompt = template
      .split('{{AI_COPY_TABLE}}').join(aiCopy.lines.join('\n'))
      .split('{{PACES_BLOCK}}').join(paces.join('\n'))
      .split('{{RACE_DATE}}').join(formatLongDate_(window.raceDate))
      .split('{{UNITS}}').join(window.units === 'mile' ? 'miles' : 'km')
      .split('{{COACH_BRIEF}}').join(brief.text)
      .split('{{PLAN_TYPE_RULES}}').join(brief.planType
        ? 'Plan type: ' + brief.planType + '. ' + PLAN_TYPES[brief.planType].rules
        : 'No plan type is set.')
      .split('{{PHASES}}').join(phasesText_(coachPlan.phases))
      .split('{{WEEK_COUNT}}').join(String(coachPlan.weeks.length))
      .split('{{PLAN_TABLE}}').join(coachPlanTable_(coachPlan));

    PropertiesService.getScriptProperties().setProperty(EXPLAIN_KEY_PREFIX + sheetId, JSON.stringify({
      weeks: coachPlan.weeks.map(function (w) { return w.week; }),
      phases: coachPlan.phases,
      fingerprint: planFingerprint_(coachPlan),
      version: version,
      builtAt: new Date().toISOString()
    }));

    var locked = coachPlan.weeks.filter(function (w) { return w.locked; }).map(function (w) { return w.week; });
    var notes = ['Weeks to explain: ' + coachPlan.weeks.length + '. Phases: ' + phasesText_(coachPlan.phases) + '.'];
    if (locked.length) notes.push('Locked weeks keep their notes and rationale: ' + locked.join(', ') + '.');
    log_(sheetId, 'explain_prompt', version, 'ok');
    return { ok: true, prompt: prompt, notes: notes, warnings: promptWarnings_(aiCopy.rows, brief.sections) };
  } catch (err) {
    return failure_(err, sheetId, 'explain_prompt', version);
  }
}

/**
 * Step 3b import. input: { sheet, reply }. Nothing is written unless every check passes. Writes the
 * Plan tab's note for athlete (U) and rationale (W) for each unlocked week, and rewrites the AI
 * rationale and Athlete summary tabs (columns B and C). Never touches sessions or coach notes (V).
 */
function importExplanation(input) {
  var version = promptVersion_(readExplainTemplate_());
  var sheetId = '';
  try {
    sheetId = parseSheetId_(input && input.sheet);
    var ss = openAthleteSheet_(sheetId);
    var saved = PropertiesService.getScriptProperties().getProperty(EXPLAIN_KEY_PREFIX + sheetId);
    if (!saved) throw new UserError_('Build the Explain my plan prompt for this sheet first.', 'no_explain_prompt');
    var build = JSON.parse(saved);
    var coachPlan = readCoachPlan_(ss);
    if (planFingerprint_(coachPlan) !== build.fingerprint) {
      throw new UserError_('The Plan tab has changed since the prompt was built. Build the prompt again and ask the AI again. Nothing was written.', 'plan_changed');
    }

    var parsed = parseReply_(input && input.reply);
    if (parsed.error) {
      log_(sheetId, 'explain_import', version, 'invalid_json');
      return { ok: false, errors: [parsed.error] };
    }
    var result = validateExplain_(parsed.data, { weeks: build.weeks, phases: build.phases });
    if (result.errors.length) {
      log_(sheetId, 'explain_import', version, 'invalid');
      return { ok: false, errors: result.errors };
    }

    var plan = ss.getSheetByName(TAB_PLAN);
    var written = 0;
    var locked = [];
    coachPlan.weeks.forEach(function (w, i) {
      if (w.locked) { locked.push(w.week); return; }
      var clean = result.clean.weeks[i];
      plan.getRange(w.row, 21).setNumberFormat('@').setValue(clean.note);      // U: note for athlete
      plan.getRange(w.row, 23).setNumberFormat('@').setValue(clean.rationale); // W: rationale
      written++;
    });

    var stamp = Utilities.formatDate(new Date(), 'Europe/London', 'd MMM yyyy HH:mm');
    writeRationaleTab_(ss, { plan: result.clean.plan, weeks: [] }, version, stamp);
    writeSummaryTab_(ss, result.clean.athleteSummary, version, stamp, true);
    SpreadsheetApp.flush();

    log_(sheetId, 'explain_import', version, 'ok');
    return {
      ok: true,
      summary: { written: written, locked: locked, tabs: [TAB_PLAN, TAB_RATIONALE, TAB_SUMMARY], warnings: pronounWarnings_(parsed.data) }
    };
  } catch (err) {
    return failure_(err, sheetId, 'explain_import', version);
  }
}

function readExplainTemplate_() {
  try {
    return HtmlService.createHtmlOutputFromFile(EXPLAIN_FILE).getContent();
  } catch (err) {
    return '';
  }
}

/**
 * The coach's plan from the Plan tab, rows 10 to 33: week (A), start date (B), phase (C), microcycle
 * days (D), the day cells (E onwards) and Locked (S). Never the notes or coach notes. Weeks with no
 * session are left out. Refuses a week whose phase is missing or not on the Lists tab.
 */
function readCoachPlan_(ss) {
  var plan = ss.getSheetByName(TAB_PLAN);
  if (!plan) throw new UserError_('This sheet has no "' + TAB_PLAN + '" tab.', 'no_plan');
  checkPlanLayout_(plan);
  var rows = PLAN_LAST_ROW - PLAN_FIRST_ROW + 1;
  var cells = plan.getRange(PLAN_FIRST_ROW, 1, rows, 14).getDisplayValues();
  var locks = plan.getRange(PLAN_FIRST_ROW, 19, rows, 1).getDisplayValues();
  var allowed = readLists_(ss).phases;
  var weeks = [];
  var problems = [];
  cells.forEach(function (c, i) {
    var dayCount = [7, 8, 10].indexOf(Number(c[3])) !== -1 ? Number(c[3]) : 7;
    var days = c.slice(4, 4 + dayCount).map(function (d) { return String(d).trim(); });
    if (!days.some(function (d) { return d !== ''; })) return;
    var week = Number(c[0]) || i + 1;
    var phase = String(c[2]).trim();
    if (allowed.indexOf(phase) === -1) {
      problems.push('Plan week ' + week + (phase ? ' has the phase "' + clip_(phase) + '", which is not on the Lists tab.' : ' has no phase.'));
    }
    weeks.push({ week: week, row: PLAN_FIRST_ROW + i, start: String(c[1]).trim(), phase: phase, days: days,
      locked: /^yes$/i.test(String(locks[i][0]).trim()) });
  });
  if (!weeks.length) problems.push('The Plan tab has no sessions yet. Accept a proposal or write your plan first.');
  if (problems.length) throw new UserError_(problems.join(' '), 'plan_incomplete', problems);

  // Consecutive weeks with the same phase make one phase, for example Base 1-3
  var groups = [];
  weeks.forEach(function (w) {
    var last = groups[groups.length - 1];
    if (last && last.name === w.phase && last.to === w.week - 1) last.to = w.week;
    else groups.push({ name: w.phase, from: w.week, to: w.week });
  });
  return {
    weeks: weeks,
    phases: groups.map(function (g) { return { name: g.name, weeks: g.from === g.to ? String(g.from) : g.from + '-' + g.to }; })
  };
}

function phasesText_(phases) {
  return phases.map(function (p) { return p.name + ' ' + p.weeks; }).join(', ');
}

/** One line per week: "Week 1 (starts 2 Nov), Base: Mon Rest | Tue Strength 45min | ...". An empty day is Rest. */
function coachPlanTable_(coachPlan) {
  return coachPlan.weeks.map(function (w) {
    var labels = w.days.length === 7 ? DAY_SHORT : w.days.map(function (d, j) { return 'Day ' + (j + 1); });
    return 'Week ' + w.week + (w.start ? ' (starts ' + w.start + ')' : '') + ', ' + w.phase + ': ' +
      w.days.map(function (d, j) { return labels[j] + ' ' + (d || 'Rest'); }).join(' | ');
  }).join('\n');
}

/** A short fingerprint of the weeks, phases and sessions, so the import can tell if the Plan tab changed. */
function planFingerprint_(coachPlan) {
  var text = JSON.stringify(coachPlan.weeks.map(function (w) { return [w.week, w.phase, w.days]; }));
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)).slice(0, 16);
}

/**
 * Checks an Explain my plan reply. ctx: { weeks: [week numbers], phases: [{ name, weeks }] }.
 * Returns { errors, clean } in the shape writeRationaleTab_ and writeSummaryTab_ take.
 */
function validateExplain_(data, ctx) {
  var errors = [];
  var err = function (message) { errors.push(message); };
  if (!isObject_(data)) return { errors: ['The reply must be one JSON object with "plan", "athlete_summary" and "weeks".'] };
  if (!isObject_(data.plan)) err('"plan" is missing or not an object.');
  if (!Array.isArray(data.weeks)) err('"weeks" is missing or not a list.');
  if (errors.length) return { errors: errors };

  var p = data.plan;
  var plan = {
    explained: true,
    departures: [], choices: [], answers_to_questions: [], b_races: [], brief_compliance: [], plan_type: '',
    follows_brief: checkText_(err, 'plan follows_brief', p.follows_brief, WORD_LIMITS.follows_brief, true),
    goal_view: '',
    goal_view_reason: checkText_(err, 'plan goal_view_reason', p.goal_view_reason, WORD_LIMITS.goal_view_reason, true),
    phases: [],
    assumptions: checkList_(err, 'plan assumptions', p.assumptions === undefined ? [] : p.assumptions)
  };
  if (GOAL_VIEWS.indexOf(p.goal_view) === -1) err('plan goal_view must be one of: ' + GOAL_VIEWS.join(', ') + '.');
  else plan.goal_view = p.goal_view;

  var expected = phasesText_(ctx.phases);
  plan.phases = checkObjects_(err, 'plan phases', p.phases, function (o, where) {
    return {
      name: String(o.name || '').trim(),
      weeks: String(o.weeks || '').trim(),
      rationale: checkText_(err, where + ' rationale', o.rationale, WORD_LIMITS.phase_rationale, true)
    };
  });
  if (phasesText_(plan.phases) !== expected) err('plan phases must be exactly: ' + expected + ' (the phases in the Plan tab).');

  var weeks = [];
  if (data.weeks.length !== ctx.weeks.length) {
    err('The reply has ' + data.weeks.length + ' weeks but the Plan tab has ' + ctx.weeks.length + '.');
  }
  data.weeks.forEach(function (w, i) {
    var label = 'Week entry ' + (i + 1);
    if (!isObject_(w)) { err(label + ' must be an object.'); return; }
    if (w.days !== undefined || w.sessions !== undefined) {
      err(label + ' contains sessions. Explain my plan never changes sessions: leave "days" out.');
    }
    if (w.week !== ctx.weeks[i]) err(label + ': "week" is ' + clip_(w.week) + ' but should be ' + ctx.weeks[i] + ' (the Plan tab\'s weeks, in order).');
    var note = checkText_(err, label + ' note_for_athlete', w.note_for_athlete, WORD_LIMITS.note_for_athlete, true);
    var hit = HEALTH_PATTERN.exec(String(w.note_for_athlete || ''));
    if (hit) err(label + ' note_for_athlete contains the health word "' + hit[1] + '". Edit it and paste again.');
    weeks.push({ week: w.week, note: note, rationale: checkText_(err, label + ' rationale', w.rationale, WORD_LIMITS.rationale, true) });
  });

  var athleteSummary = checkAthleteSummary_(err, data.athlete_summary, plan.phases);
  return { errors: errors, clean: { plan: plan, weeks: weeks, athleteSummary: athleteSummary } };
}

/** Column C of the Athlete summary tab, by section. Refuses plans imported before prompt v4. */
function readAthleteSummary_(ss) {
  var sheet = ss.getSheetByName(TAB_SUMMARY);
  if (!sheet) {
    throw new UserError_('There is no "' + TAB_SUMMARY + '" tab. Build the prompt (v4 or later), ask the AI and import the reply first.', 'no_summary');
  }
  var values = sheet.getDataRange().getDisplayValues();
  var rows = [];
  SUMMARY_ROWS.forEach(function (label) {
    for (var r = 0; r < values.length; r++) {
      if (String(values[r][0]).trim() === label) {
        var text = String(values[r][2] || '').trim();
        if (text) rows.push({ label: label, text: text });
        return;
      }
    }
  });
  if (rows.length === 0) throw new UserError_('The "' + TAB_SUMMARY + '" tab has nothing in column C. Write or accept the drafts first.', 'summary_empty');
  return rows;
}

/** Fills the published copy through the template's named ranges. Values only. */
function fillPublished_(pub, view, summary) {
  var named = function (name) {
    var range = pub.getRangeByName(name);
    if (!range) throw new UserError_('The athlete plan template has no named range "' + name + '". Check Data > Named ranges.', 'template_range');
    return range;
  };
  var text = function (x) { return guard_(String(x || '')); };

  named('AP_ATHLETE').setValue(text(view.athlete));
  named('AP_RACE').setValue(text(view.race));
  named('AP_RACE_DATE').setValue(text(view.raceDate));
  named('AP_TARGET').setValue(text(view.target));
  named('AP_UPDATED').setValue(Utilities.formatDate(new Date(), 'Europe/London', 'd MMM yyyy'));
  if (pub.getRangeByName('AP_PACE')) {
    // Wider layout: zone, pace (B:D merged) and effort (E:J merged) are separate ranges
    named('AP_PACE_ZONE').setValues(view.paces.map(function (row) { return [text(row[0])]; }));
    named('AP_PACE').setValues(view.paces.map(function (row) { return [text(row[1])]; }));
    named('AP_EFFORT').setValues(view.paces.map(function (row) { return [text(row[2])]; }));
  } else {
    named('AP_PACES').setValues(view.paces.map(function (row) { return row.map(text); }));
  }
  named('AP_NOTE').setValue(text(view.note));

  var weeksRange = named('AP_WEEKS');
  var rows = weeksRange.getNumRows();
  if (view.weeks.length > rows) throw new UserError_('The plan has ' + view.weeks.length + ' weeks but the template has room for ' + rows + '.', 'template_too_small');
  var cols = weeksRange.getNumColumns();
  var body = [];
  for (var i = 0; i < rows; i++) {
    var cells = i < view.weeks.length ? view.weeks[i].cells.map(text) : [];
    while (cells.length < cols) cells.push('');
    body.push(cells.slice(0, cols));
  }
  weeksRange.setValues(body);
  var planSheet = weeksRange.getSheet();
  planSheet.showRows(weeksRange.getRow(), rows);
  if (view.weeks.length < rows) planSheet.hideRows(weeksRange.getRow() + view.weeks.length, rows - view.weeks.length);

  var summaryRange = named('AP_SUMMARY');
  var labels = summaryRange.getValues();
  var aboutSheet = summaryRange.getSheet();
  aboutSheet.showRows(summaryRange.getRow(), labels.length);
  var filled = labels.map(function (row, i) {
    var match = summary.filter(function (s) { return s.label === String(row[0]).trim(); })[0];
    if (!match) aboutSheet.hideRows(summaryRange.getRow() + i);
    return [row[0], match ? text(match.text) : ''];
  });
  summaryRange.setValues(filled);
}

/** A Drive file by ID if it still exists and is not in the bin, else null. */
function existingFile_(id) {
  if (!id) return null;
  try {
    var f = DriveApp.getFileById(id);
    return f.isTrashed() ? null : f;
  } catch (err) {
    return null;
  }
}

function cleanFileName_(name) {
  return String(name).replace(/[\u0000-\u001f\u007f\/\\]/g, ' ').replace(/\s+/g, ' ').trim().substring(0, 120);
}

/** "2026-12-24" as "24 Dec 2026"; anything else unchanged. */
function niceDate_(text) {
  var d = parseDate_(text);
  return d ? Utilities.formatDate(d, 'UTC', 'd MMM yyyy') : String(text);
}

/** The weeks on the AI proposal tab, as written by the import. */
function readProposal_(ss) {
  var sheet = ss.getSheetByName(TAB_PROPOSAL);
  if (!sheet) throw new UserError_('There is no "' + TAB_PROPOSAL + '" tab yet. Import an AI reply first.', 'no_proposal');
  var values = sheet.getDataRange().getValues();
  var header = values[8] || [];
  if (String(header[0]).trim() !== 'Week' || String(header[2]).trim() !== 'Phase' || String(header[4]).trim() !== 'Day 1' ||
      String(header[20]).trim() !== 'Note for athlete' || String(header[22]).trim() !== 'Rationale') {
    throw new UserError_('The "' + TAB_PROPOSAL + '" tab is not in the expected layout. Import the AI reply again.', 'proposal_layout');
  }
  var weeks = [];
  for (var r = 9; r < values.length && String(values[r][0]).trim() !== ''; r++) {
    var v = values[r];
    if (Number(v[0]) !== weeks.length + 1) {
      throw new UserError_('The "' + TAB_PROPOSAL + '" tab has a gap in its week numbers at row ' + (r + 1) + '. Import the AI reply again.', 'proposal_gap');
    }
    weeks.push({
      phase: String(v[2]),
      days: [v[4], v[5], v[6], v[7], v[8], v[9], v[10]].map(String),
      note: String(v[20]),
      coach: String(v[21]),
      rationale: String(v[22])
    });
  }
  if (weeks.length === 0) throw new UserError_('The "' + TAB_PROPOSAL + '" tab has no weeks. Import an AI reply first.', 'proposal_empty');
  return weeks;
}

/** The Plan tab must have the template's headers where Accept writes. */
function checkPlanLayout_(plan) {
  var h = plan.getRange(9, 1, 1, 23).getDisplayValues()[0];
  var ok = h[2] === 'Phase' && h[4] === 'Day 1' && h[10] === 'Day 7' && h[18] === 'Locked' && h[20] === 'Note for athlete';
  if (!ok) throw new UserError_('The Plan tab is not in the template layout (row 9 headers). Nothing was changed.', 'plan_layout');
}

/** Weeks from the Brief start date to the week containing the race, as the prompt would ask for now. */
function weeksFromSheet_(ss) {
  var brief = ss.getSheetByName(TAB_BRIEF);
  if (!brief) throw new UserError_('This sheet has no "' + TAB_BRIEF + '" tab.', 'no_brief');
  var values = brief.getDataRange().getValues();
  var display = brief.getDataRange().getDisplayValues();
  var start = null;
  for (var r = 0; r < values.length; r++) {
    if (String(values[r][0]).trim() !== SETTING.start) continue;
    var raw = values[r][1];
    if (Object.prototype.toString.call(raw) === '[object Date]' && !isNaN(raw.getTime())) start = utcDate_(raw.getFullYear(), raw.getMonth(), raw.getDate());
    else start = parseDate_(display[r][1]);
  }
  if (!start) throw new UserError_('Set "' + SETTING.start + '" on the Brief tab.', 'no_start');
  var race = parseDate_(readAiCopy_(ss).find(LABEL_RACE_DATE));
  if (!race) throw new UserError_('No valid "' + LABEL_RACE_DATE + '" in the AI copy tab.', 'no_race_date');
  return weeksBetween_(start, race);
}

function rowHasContent_(sessions, notes) {
  var cells = [sessions[0]].concat(sessions.slice(2), notes); // skip D (the 7)
  return cells.some(function (v) { return String(v).trim() !== ''; });
}

/** A short fingerprint of a Plan row (C:K and U:W), so later Accepts can spot hand edits. Stores no content. */
function rowHash_(sessions, notes) {
  var text = sessions.concat(notes).map(function (v) { return String(v).replace(/^'/, '').trim(); }).join('\u001f');
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)).slice(0, 16);
}

/** Strings that cannot run as formulas in the Plan tab. Numbers pass through. */
function guardValue_(v) {
  return typeof v === 'string' ? guard_(v.replace(/^'/, '')) : v;
}

// ---------------------------------------------------------------------------
// Opening and reading the athlete sheet
// ---------------------------------------------------------------------------

/** An error whose message is safe to show on the page. */
function UserError_(message, code, list) {
  this.message = message;
  this.code = code;
  this.list = list || [message];
}

function failure_(err, sheetId, action, version) {
  if (err instanceof UserError_) {
    log_(sheetId, action, version, err.code);
    return { ok: false, errors: err.list };
  }
  log_(sheetId, action, version, 'error');
  return { ok: false, errors: ['Something went wrong. Check the sheet link and try again.'] };
}

function parseSheetId_(value) {
  var text = String(value || '').trim();
  var match = /\/d\/([a-zA-Z0-9_-]{20,})/.exec(text) || /^([a-zA-Z0-9_-]{20,})$/.exec(text);
  if (!match) throw new UserError_('Paste the athlete sheet link or its ID.', 'bad_link');
  return match[1];
}

/** FOLDER_ID from Script Properties, tolerating spaces or a pasted folder URL. */
function folderId_() {
  var raw = String(PropertiesService.getScriptProperties().getProperty('FOLDER_ID') || '').trim();
  var match = /folders\/([a-zA-Z0-9_-]+)/.exec(raw);
  return match ? match[1] : raw;
}

/** The spreadsheet, only if it is a Google Sheet directly inside the athlete folder. */
function openAthleteSheet_(sheetId) {
  var folderId = folderId_();
  if (!folderId) throw new UserError_('FOLDER_ID is not set in Script Properties.', 'no_folder_id');

  var file;
  try {
    file = DriveApp.getFileById(sheetId);
  } catch (err) {
    throw new UserError_('That sheet could not be opened.', 'not_found');
  }
  if (file.getMimeType() !== MimeType.GOOGLE_SHEETS) {
    throw new UserError_('That file is not a Google Sheet.', 'not_a_sheet');
  }

  var inFolder = false;
  var parentNames = [];
  var parents = file.getParents();
  while (parents.hasNext()) {
    var parent = parents.next();
    if (parent.getId() === folderId) inFolder = true;
    parentNames.push('"' + parent.getName() + '"');
  }
  if (!inFolder) {
    var expected = '';
    try { expected = ' The tool expects "' + DriveApp.getFolderById(folderId).getName() + '".'; } catch (err) { expected = ' FOLDER_ID does not match any folder.'; }
    throw new UserError_('That sheet is not in the athlete folder, so it was refused. It is in ' +
      (parentNames.join(', ') || 'no folder') + '.' + expected, 'outside_folder');
  }

  return SpreadsheetApp.openById(sheetId);
}

/** Label and answer rows from the AI copy tab. Never falls back to the Athlete tab. */
function readAiCopy_(ss) {
  var sheet = ss.getSheetByName(TAB_AI_COPY);
  if (!sheet) {
    throw new UserError_('This sheet has no "' + TAB_AI_COPY + '" tab. Add it (see the template) and try again. The Athlete tab is never used.', 'no_ai_copy');
  }

  var values = sheet.getDataRange().getDisplayValues();
  var rows = [];
  values.forEach(function (row) {
    var label = String(row[0] || '').trim();
    var answer = String(row[1] || '').replace(/\s*\n\s*/g, ' / ').trim();
    if (label && answer) rows.push({ label: label, answer: answer });
  });
  if (rows.length === 0) {
    throw new UserError_('The "' + TAB_AI_COPY + '" tab is empty. Check its formula.', 'ai_copy_empty');
  }

  return {
    rows: rows,
    lines: rows.map(function (r) { return r.label + ': ' + r.answer; }),
    find: function (label) {
      for (var i = 0; i < rows.length; i++) if (rows[i].label === label) return rows[i].answer;
      return '';
    }
  };
}

/** Race date and units from the AI copy tab, plan start from the Brief, and the number of weeks to return. */
function readWindow_(aiCopy, brief) {
  var raceDate = parseDate_(aiCopy.find(LABEL_RACE_DATE));
  if (!raceDate) throw new UserError_('No valid "' + LABEL_RACE_DATE + '" in the AI copy tab.', 'no_race_date');

  var unitsAnswer = aiCopy.find(LABEL_UNITS).toLowerCase();
  var units = unitsAnswer.indexOf('mile') === 0 ? 'mile' : 'km';

  var weeks = weeksBetween_(brief.planStart, raceDate);
  if (weeks < 1) throw new UserError_('The race date is before the plan start on the Brief tab.', 'race_before_start');
  if (weeks > MAX_WEEKS) {
    throw new UserError_('That is ' + weeks + ' weeks. The most this tool handles is ' + MAX_WEEKS + '. Set a later "First week starts" on the Brief tab.', 'too_many_weeks');
  }
  return { planStart: brief.planStart, raceDate: raceDate, units: units, weeks: weeks };
}

/**
 * The Brief tab: each section's mode and text, and the plan settings.
 * Returns { text, sections, aiSections, questions, planStart, notes }. Lists every problem at once.
 */
function readBrief_(ss, aiCopy) {
  var sheet = ss.getSheetByName(TAB_BRIEF);
  if (!sheet) throw new UserError_('This sheet has no "' + TAB_BRIEF + '" tab.', 'no_brief');
  var range = sheet.getDataRange();
  var values = range.getValues();
  var display = range.getDisplayValues();
  var findRow = function (label) {
    for (var r = 0; r < values.length; r++) if (String(values[r][0]).trim() === label) return r;
    return -1;
  };
  if (findRow('Section') === -1) {
    throw new UserError_('The Brief tab is not in the v8 layout. Create the athlete sheet from template v8 or later.', 'brief_old_layout');
  }

  var problems = [];
  var lines = [];
  var sections = [];
  var aiSections = [];
  var questions = [];

  var runnerHasBRaces = !!aiCopy && aiCopy.rows.some(function (row) { return /^B race \d+: date$/.test(row.label); });

  BRIEF_SECTIONS.forEach(function (def) {
    var r = findRow(def.name);
    if (r === -1) {
      if (!def.optional) problems.push('The Brief tab has no "' + def.name + '" row.');
      return;
    }
    var mode = String(display[r][1] || '').trim();
    if (def.name === B_RACES_SECTION && mode === MODE_AI && !runnerHasBRaces) return;
    var text = String(display[r][2] || '').trim();
    var allowed = def.defaultText ? [MODE_COACH, MODE_AI] : [MODE_COACH, MODE_NONE];
    if (allowed.indexOf(mode) === -1) {
      problems.push('"' + def.name + '": choose ' + allowed.join(' or ') + ' in column B.');
      return;
    }
    if (mode === MODE_COACH) {
      if (!text) { problems.push('"' + def.name + '" is set to Coach specifies but column C is empty.'); return; }
      sections.push({ name: def.name, text: text });
      lines.push('- ' + def.name + ': Coach specifies: ' + text.replace(/\s*\n\s*/g, ' / '));
      if (def.name === QUESTIONS_SECTION) {
        questions = text.split(/\r?\n/).map(function (q) { return q.trim(); }).filter(Boolean);
      }
    } else if (mode === MODE_AI) {
      aiSections.push(def.name);
      lines.push('- ' + def.name + ': AI to choose. ' + def.defaultText);
    }
  });

  var setting = function (label) {
    var r = findRow(label);
    return r === -1 ? { value: '', display: '' } : { value: values[r][1], display: String(display[r][1] || '').trim() };
  };
  var notes = [];

  var startCell = setting(SETTING.start);
  var raw = startCell.value;
  var planStart = null;
  if (Object.prototype.toString.call(raw) === '[object Date]' && !isNaN(raw.getTime())) {
    planStart = utcDate_(raw.getFullYear(), raw.getMonth(), raw.getDate());
  } else if (startCell.display) {
    planStart = parseDate_(startCell.display);
  }
  if (!planStart) problems.push('Set "' + SETTING.start + '" on the Brief tab to the Monday the plan starts.');
  else if (planStart.getUTCDay() !== 1) problems.push('"' + SETTING.start + '" on the Brief tab must be a Monday.');

  var metric = setting(SETTING.metric).display;
  if (!metric) { metric = 'Distance'; notes.push('"' + SETTING.metric + '" is empty on the Brief tab, so Distance was used.'); }
  var load = setting(SETTING.load).display;
  if (!load) { load = '3:1 step'; notes.push('"' + SETTING.load + '" is empty on the Brief tab, so 3:1 step was used.'); }
  var cut = setting(SETTING.cut).display || '0.25';
  var warmup = Number(setting(SETTING.warmup).value) || 0;

  // Template v8.3. Sheets made before it have no Plan type row and get no plan type rules.
  var planTypeRow = findRow(SETTING.planType);
  var planType = planTypeRow === -1 ? '' : String(display[planTypeRow][1] || '').trim();
  if (planTypeRow === -1) {
    notes.push('This sheet has no "' + SETTING.planType + '" setting (template v8.3), so no plan type rules were added.');
  } else if (!PLAN_TYPES[planType]) {
    problems.push('Choose a "' + SETTING.planType + '" on the Brief tab' + suggestPlanType_(aiCopy) + '.');
  }

  if (problems.length) throw new UserError_(problems.join(' '), 'brief_incomplete', problems);

  var settingsLine = 'Plan settings: first week starts ' + formatLongDate_(planStart) +
    '; primary metric ' + metric + '; load strategy ' + load + '; down-week cut ' + cut +
    (warmup > 0
      ? '; warm-up and cool-down ' + warmup + ' min easy each, before and after every Tempo and Interval day.'
      : '; no warm-up or cool-down is added.');

  return {
    text: (lines.length ? lines.join('\n') : '- Every section is set to None.') + '\n\n' + settingsLine,
    sections: sections,
    aiSections: aiSections,
    questions: questions,
    planStart: planStart,
    warmup: warmup,
    planType: planType,
    coachSections: sections.map(function (s) { return s.name; }).filter(function (n) { return n !== QUESTIONS_SECTION; }),
    notes: notes
  };
}

/** What the last prompt for this sheet asked for, or the same calculation again from the sheet. */
function expectedWindow_(ss, sheetId) {
  var saved = PropertiesService.getScriptProperties().getProperty(BUILD_KEY_PREFIX + sheetId);
  if (saved) {
    var build = JSON.parse(saved);
    return {
      weeks: build.weeks, planStart: build.planStart, raceDate: build.raceDate,
      units: build.units || '', aiSections: build.aiSections || [], questions: build.questions || 0,
      warmup: build.warmup || 0, planType: build.planType || '', coachSections: build.coachSections, source: 'prompt'
    };
  }
  var aiCopy = readAiCopy_(ss);
  var brief = readBrief_(ss, aiCopy);
  var window = readWindow_(aiCopy, brief);
  return {
    weeks: window.weeks, planStart: isoDate_(window.planStart), raceDate: isoDate_(window.raceDate),
    units: window.units, aiSections: brief.aiSections, questions: brief.questions.length,
    warmup: brief.warmup || 0, planType: brief.planType, coachSections: brief.coachSections, source: 'sheet'
  };
}

/** Monday = 0 ... Sunday = 6, or null. */
function dayIndex_(date) {
  return date ? (date.getUTCDay() + 6) % 7 : null;
}

/** "- Week 1: Mon 2 Nov to Sun 8 Nov" for every week of the plan, so the AI can place dated days. */
function weekDates_(planStart, weeks) {
  var lines = [];
  for (var w = 0; w < weeks; w++) {
    var mon = new Date(planStart.getTime() + w * 7 * 86400000);
    var sun = new Date(mon.getTime() + 6 * 86400000);
    lines.push('  - Week ' + (w + 1) + ': Mon ' + shortDate_(mon) + ' to Sun ' + shortDate_(sun));
  }
  return lines.join('\n');
}

function shortDate_(date) {
  return date.getUTCDate() + ' ' + MONTHS_SHORT[date.getUTCMonth()];
}

/** Day names from an answer like "Mon, Wed". */
function daysFrom_(text) {
  return String(text || '').split(',').map(function (d) { return d.trim(); }).filter(function (d) { return DAY_SHORT.indexOf(d) !== -1; });
}

/** Warnings about the runner's answers, shown before the prompt is copied. Labels only, never answers. */
function answerWarnings_(aiCopy) {
  var fixed = daysFrom_(aiCopy.find(LABEL_FIXED_REST));
  var both = daysFrom_(aiCopy.find(LABEL_DAYS_AVAILABLE)).filter(function (d) { return fixed.indexOf(d) !== -1; });
  return both.length
    ? ['"' + LABEL_DAYS_AVAILABLE + '" and "' + LABEL_FIXED_REST + '" both include ' + both.join(', ') + '. Settle it in the Brief (Firm rules) before asking the AI.']
    : [];
}

/** Minutes for one day string, walks included, or null when it is a distance (no pace is assumed). Tempo and Interval add the warm-up and cool-down. */
function sessionMinutes_(text, warmup) {
  var space = text.indexOf(' ');
  if (space === -1) return null;
  var token = text.slice(0, space);
  var check = checkDay_(text, [token], '');
  if (check.error || typeof check.sessionMinutes !== 'number') return null;
  var minutes = check.sessionMinutes;
  if (token === 'Tempo' || token === 'Interval') minutes += 2 * (Number(warmup) || 0);
  return minutes;
}

/**
 * Warnings on an imported plan (nothing is refused): sessions on holiday or travel dates, and
 * sessions longer than the time the runner has. Reads only the AI copy answers it needs.
 */
function planWarnings_(weeks, aiCopy, planStart, warmup) {
  var warnings = [];
  if (!planStart) return warnings;

  var holidays = [];
  aiCopy.rows.forEach(function (row) {
    var m = HOLIDAY_FROM.exec(row.label);
    if (!m) return;
    var from = parseDate_(row.answer);
    var to = parseDate_(aiCopy.find('Holiday or travel ' + m[1] + ': to (date)'));
    if (from && to && to >= from) holidays.push({ n: m[1], from: from, to: to });
  });
  var weekday = Number(aiCopy.find(LABEL_TIME_WEEKDAY)) || 0;
  var weekend = Number(aiCopy.find(LABEL_TIME_WEEKEND)) || 0;

  weeks.forEach(function (w) {
    w.days.forEach(function (text, j) {
      if (!text || text === 'Rest') return;
      var date = new Date(planStart.getTime() + ((w.week - 1) * 7 + j) * 86400000);
      var where = 'Week ' + w.week + ', ' + DAY_NAMES[j] + ' ' + shortDate_(date);
      holidays.forEach(function (h) {
        if (date >= h.from && date <= h.to) {
          warnings.push(where + ': ' + text + ' falls in holiday or travel ' + h.n + ' (' + shortDate_(h.from) + ' to ' + shortDate_(h.to) + ').');
        }
      });
      var limit = j < 5 ? weekday : weekend;
      var minutes = sessionMinutes_(text, warmup);
      if (limit > 0 && minutes !== null && minutes > limit) {
        warnings.push(where + ': ' + text + ' takes about ' + Math.round(minutes) + ' min, more than the ' + limit + ' min the runner has on ' + (j < 5 ? 'a weekday' : 'the weekend') + '.');
      }
    });
  });
  return warnings;
}

/** " (... so Run/Walk is likely the right type)" when the runner reports no current running, otherwise "". */
function suggestPlanType_(aiCopy) {
  if (!aiCopy) return '';
  var volume = aiCopy.find(LABEL_VOLUME);
  var runs = aiCopy.find(LABEL_RUNS);
  var none = (volume !== '' && Number(volume) === 0) || (runs !== '' && Number(runs) === 0);
  return none ? ' (the runner reports no current running, so Run/Walk is likely the right type)' : ': Run/Walk, Foundation, Development or Performance';
}

/** Signs that the Brief was written for a different athlete. Fixed wording only, never the Brief text. */
function briefClashWarnings_(aiCopy, brief) {
  var volumeText = aiCopy.find(LABEL_VOLUME);
  var runsText = aiCopy.find(LABEL_RUNS);
  var volume = Number(volumeText) || 0;
  var runs = Number(runsText) || 0;
  var noRunning = (volumeText !== '' && volume === 0) || (runsText !== '' && runs === 0);
  var check = ' Check the Brief matches this athlete.';
  var warnings = [];
  if (brief.planType === 'Run/Walk' && (volume > 0 || runs > 0)) {
    warnings.push('Plan type is Run/Walk, but the runner reports current running (weekly volume ' + volume + ', ' + runs + ' runs a week).' + check);
  }
  if (brief.planType && brief.planType !== 'Run/Walk' && noRunning) {
    warnings.push('Plan type is ' + brief.planType + ', but the runner reports no current running.' + check);
  }
  var describesReturn = brief.sections.some(function (s) { return RETURN_PATTERN.test(s.text); });
  if (describesReturn && runs >= 2) {
    warnings.push('The Brief describes a return to running or run/walk, but the runner reports ' + runs + ' runs a week.' + check);
  }
  return warnings;
}

/** He, she and the rest anywhere in the reply. The runner is "the runner" or "you". */
function pronounWarnings_(data) {
  var found = {};
  var count = 0;
  var walk = function (v) {
    if (typeof v === 'string') {
      (v.match(PRONOUN_PATTERN) || []).forEach(function (w) { found[w.toLowerCase()] = true; count++; });
    } else if (Array.isArray(v)) {
      v.forEach(walk);
    } else if (v && typeof v === 'object') {
      Object.keys(v).forEach(function (k) { walk(v[k]); });
    }
  };
  walk(data);
  return count
    ? ['The reply uses "' + Object.keys(found).join('", "') + '" (' + count + ' times). Change it to "the runner" or "you" before publishing.']
    : [];
}

/** Fixed result cells on the Paces tab (template v7), as displayed. */
function readPaces_(ss) {
  var sheet = ss.getSheetByName(TAB_PACES);
  if (!sheet) throw new UserError_('This sheet has no "' + TAB_PACES + '" tab.', 'no_paces');
  var v = sheet.getRange('A1:K41').getDisplayValues();
  var cell = function (a1) {
    var col = a1.charCodeAt(0) - 65;
    var row = Number(a1.slice(1)) - 1;
    return String(v[row][col] || '').trim();
  };

  var lines = [];
  var add = function (label, value) { if (value) lines.push(label + ': ' + value); };

  add(cell('A4'), cell('B4'));
  add(cell('A5'), cell('B5'));
  add(cell('A6'), cell('B6'));
  add(cell('A7'), cell('B7'));

  var predictions = [];
  for (var r = 21; r <= 24; r++) {
    if (cell('C' + r)) {
      predictions.push('- ' + cell('A' + r) + ': ' + cell('C' + r) + ' (' + cell('D' + r) + ' /km, ' + cell('E' + r) + ' /mile)');
    }
  }
  if (predictions.length) lines.push('Predicted race times from the baseline:', predictions.join('\n'));

  var zones = [];
  for (var z = 30; z <= 33; z++) {
    if (cell('J' + z)) zones.push('- ' + cell('A' + z) + ': ' + cell('J' + z) + (cell('K' + z) ? ' (effort ' + cell('K' + z) + ')' : ''));
  }
  if (zones.length) lines.push('Training paces (Long runs use Easy pace):', zones.join('\n'));

  add(cell('A37'), cell('B37'));
  add(cell('A39'), cell('B39'));
  add('Goal check', cell('B41'));

  if (lines.length === 0) lines.push('No paces calculated yet (the Paces tab needs a baseline).');
  return lines;
}

/** Tokens, phases and units from the Lists tab, found by their header names. */
function readLists_(ss) {
  var sheet = ss.getSheetByName(TAB_LISTS);
  if (!sheet) throw new UserError_('This sheet has no "' + TAB_LISTS + '" tab.', 'no_lists');
  var values = sheet.getDataRange().getDisplayValues();

  var column = function (header) {
    for (var r = 0; r < values.length; r++) {
      var c = values[r].indexOf(header);
      if (c !== -1) {
        var out = [];
        for (var i = r + 1; i < values.length && String(values[i][c]).trim() !== ''; i++) out.push(String(values[i][c]).trim());
        return out;
      }
    }
    throw new UserError_('The Lists tab has no "' + header + '" column.', 'lists_header_missing');
  };

  return { tokens: column(LIST_TOKENS), phases: column(LIST_PHASES), units: column(LIST_UNITS) };
}

// ---------------------------------------------------------------------------
// Prompt warnings (section 4.6). Name the field and the kind, never the text.
// ---------------------------------------------------------------------------

/** A warning if the plan would start before this week's Monday. */
function startWarnings_(planStart, now) {
  var today = utcDate_(now.getFullYear(), now.getMonth(), now.getDate());
  var thisMonday = new Date(today.getTime() - ((today.getUTCDay() + 6) % 7) * 86400000);
  if (planStart.getTime() >= thisMonday.getTime()) return [];
  return ['"' + SETTING.start + '" (' + isoDate_(planStart) + ') is in the past, so the plan would start before this week. ' +
    'Change it on the Brief tab if that is not what you want.'];
}

function promptWarnings_(rows, sections) {
  var warnings = [];
  var check = function (field, text) {
    if (HEALTH_PATTERN.test(text)) warnings.push('"' + field + '" contains a health word.');
    if (EMAIL_PATTERN.test(text)) warnings.push('"' + field + '" contains what looks like an email address.');
    if (PHONE_PATTERN.test(text)) warnings.push('"' + field + '" contains what looks like a phone number.');
  };
  rows.forEach(function (r) { check(r.label, r.answer); });
  (sections || []).forEach(function (sec) {
    check('Brief: ' + sec.name, sec.text);
    if (sec.name === HEALTH_SECTION) {
      warnings.push('"Brief: ' + HEALTH_SECTION + '" is filled in. Check it uses training terms only: no conditions, body parts or diagnoses.');
    }
  });
  return warnings;
}

// ---------------------------------------------------------------------------
// Reply parsing and validation
// ---------------------------------------------------------------------------

function parseReply_(reply) {
  var text = String(reply || '').trim();
  if (!text) return { error: 'Paste the AI reply first.' };
  var fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (fenced) text = fenced[1].trim();
  try {
    return { data: JSON.parse(text) };
  } catch (err) {
    return { error: 'The reply is not valid JSON. Ask the AI to reply with the JSON code block only, then paste it again.' };
  }
}

/**
 * Checks a parsed reply. ctx: { tokens, phases, weeksExpected }.
 * Returns { errors: [...], clean } where clean holds sheet-safe values (formula guard applied).
 */
function validateReply_(data, ctx) {
  var errors = [];
  var err = function (message) { errors.push(message); };

  if (!isObject_(data)) return { errors: ['The reply must be one JSON object with "plan" and "weeks".'] };
  if (!isObject_(data.plan)) err('"plan" is missing or not an object.');
  if (!Array.isArray(data.weeks)) err('"weeks" is missing or not a list.');
  if (errors.length) return { errors: errors };

  // ---- plan ----
  var p = data.plan;
  var names = ctx.briefSections || [];
  var plan = {
    departures: checkObjects_(err, 'plan departures', p.departures, function (o, where) {
      checkSectionName_(err, where, o.section, names);
      return {
        section: guard_(String(o.section || '')),
        what: checkText_(err, where + ' what', o.what, WORD_LIMITS.short, true),
        why: checkText_(err, where + ' why', o.why, WORD_LIMITS.short, true)
      };
    }),
    choices: checkObjects_(err, 'plan choices', p.choices, function (o, where) {
      checkSectionName_(err, where, o.section, names);
      return {
        section: String(o.section || ''),
        choice: checkText_(err, where + ' choice', o.choice, WORD_LIMITS.short, true),
        reason: checkText_(err, where + ' reason', o.reason, WORD_LIMITS.short, true)
      };
    }),
    follows_brief: checkText_(err, 'plan follows_brief', p.follows_brief, WORD_LIMITS.follows_brief, true),
    goal_view: '',
    goal_view_reason: checkText_(err, 'plan goal_view_reason', p.goal_view_reason, WORD_LIMITS.goal_view_reason, true),
    phases: [],
    answers_to_questions: checkObjects_(err, 'plan answers_to_questions', p.answers_to_questions, function (o, where) {
      return {
        question: checkText_(err, where + ' question', o.question, null, true),
        answer: checkText_(err, where + ' answer', o.answer, WORD_LIMITS.answer, true)
      };
    }),
    assumptions: checkList_(err, 'plan assumptions', p.assumptions)
  };

  // Every section left to the AI needs a choice; questions need answers
  (ctx.aiSections || []).forEach(function (name) {
    var found = plan.choices.some(function (c) { return c.section === name; });
    if (!found) err('plan choices has no entry for "' + name + '", which the brief left to the AI.');
  });
  if ((ctx.questionsCount || 0) > 0 && plan.answers_to_questions.length === 0) {
    err('plan answers_to_questions is empty but the brief asked ' + ctx.questionsCount + ' question(s).');
  }

  if (GOAL_VIEWS.indexOf(p.goal_view) === -1) err('plan goal_view must be one of: ' + GOAL_VIEWS.join(', ') + '.');
  else plan.goal_view = p.goal_view;

  if (!Array.isArray(p.phases)) {
    err('plan phases must be a list.');
  } else {
    p.phases.forEach(function (ph, i) {
      var where = 'plan phase ' + (i + 1);
      if (!isObject_(ph)) { err(where + ' must be an object.'); return; }
      if (ctx.phases.indexOf(ph.name) === -1) err(where + ': "' + clip_(ph.name) + '" is not a phase on the Lists tab.');
      plan.phases.push({
        name: guard_(String(ph.name || '')),
        weeks: checkText_(err, where + ' weeks', ph.weeks, null, true),
        rationale: checkText_(err, where + ' rationale', ph.rationale, WORD_LIMITS.phase_rationale, true)
      });
    });
  }

  // ---- weeks ----
  var weeks = [];
  if (data.weeks.length > MAX_WEEKS) err('There are ' + data.weeks.length + ' weeks. The most allowed is ' + MAX_WEEKS + '.');
  if (data.weeks.length !== ctx.weeksExpected) {
    err('The reply has ' + data.weeks.length + ' weeks but the prompt asked for ' + ctx.weeksExpected + '.');
  }

  var raceCount = 0;
  var bRaceDays = [];
  var lastIndex = data.weeks.length - 1;

  data.weeks.forEach(function (w, i) {
    var label = 'Week ' + (i + 1);
    if (!isObject_(w)) { err(label + ' must be an object.'); return; }

    if (w.week !== i + 1) {
      err(label + ': "week" is ' + clip_(w.week) + ' but should be ' + (i + 1) + ' (weeks are numbered 1 upwards with no gaps).');
    } else {
      label = 'Week ' + w.week;
    }

    if (ctx.phases.indexOf(w.phase) === -1) err(label + ': phase "' + clip_(w.phase) + '" is not a phase on the Lists tab.');

    var days = [];
    var longest = null;
    if (!Array.isArray(w.days) || w.days.length !== 7) {
      err(label + ': "days" must have exactly 7 entries, Monday to Sunday.');
    } else {
      w.days.forEach(function (d, j) {
        var check = checkDay_(d, ctx.tokens, ctx.units);
        var where = label + ', ' + DAY_NAMES[j];
        if (check.error) err(where + ': ' + check.error);
        if (check.token === 'Race') {
          raceCount++;
          if (i !== lastIndex) err(where + ': Race is only allowed in the last week. If this is a B race, write it as BRace.');
          else if (typeof ctx.raceDay === 'number' && j !== ctx.raceDay) err(where + ': Race must be on race day, ' + DAY_NAMES[ctx.raceDay] + '.');
        }
        if (check.token === B_RACE_TOKEN) bRaceDays.push({ week: i + 1, day: DAY_SHORT[j], where: where });
        days.push(check.value);
        if (typeof check.longestRun === 'number' && RUN_TOKENS.indexOf(check.token) !== -1) longest = Math.max(longest || 0, check.longestRun);
      });
    }

    if (typeof w.target_total_km !== 'number' || !isFinite(w.target_total_km) || w.target_total_km < 0) {
      err(label + ': "target_total_km" must be a number of 0 or more.');
    }

    var note = checkText_(err, label + ' note_for_athlete', w.note_for_athlete, WORD_LIMITS.note_for_athlete, false);
    var healthWord = HEALTH_PATTERN.exec(String(w.note_for_athlete || ''));
    if (healthWord) err(label + ' note_for_athlete contains the health word "' + healthWord[1] + '". Edit it and paste again.');

    weeks.push({
      week: i + 1,
      phase: guard_(String(w.phase || '')),
      days: days,
      longestRun: longest,
      target_total: typeof w.target_total_km === 'number' ? w.target_total_km : '',
      note_for_athlete: note,
      coach_note: checkText_(err, label + ' coach_note', w.coach_note, WORD_LIMITS.coach_note, false),
      rationale: checkText_(err, label + ' rationale', w.rationale, WORD_LIMITS.rationale, true),
      based_on: checkList_(err, label + ' based_on', w.based_on).join(', ')
    });
  });

  if (raceCount > 1) err('Race appears ' + raceCount + ' times. It is allowed at most once, in the last week.');
  if (raceCount === 0 && typeof ctx.raceDay === 'number' && data.weeks.length === ctx.weeksExpected) {
    err('The last week needs Race on race day, ' + DAY_NAMES[ctx.raceDay] + '.');
  }

  // ---- B races (prompt v5): exactly one plan.b_races entry for each BRace day ----
  var bRaces = [];
  if (p.b_races !== undefined || bRaceDays.length) {
    bRaces = checkObjects_(err, 'plan b_races', p.b_races === undefined ? [] : p.b_races, function (o, where) {
      var day = String(o.day || '').trim();
      var target = typeof o.target_time === 'string' ? o.target_time.trim() : '';
      if (typeof o.week !== 'number' || o.week !== Math.floor(o.week) || o.week < 1 || o.week > data.weeks.length) {
        err(where + ': "week" must be a week number from 1 to ' + data.weeks.length + '.');
      }
      if (DAY_SHORT.indexOf(day) === -1) err(where + ': "day" must be one of ' + DAY_SHORT.join(', ') + '.');
      if (B_RACE_APPROACHES.indexOf(o.approach) === -1) err(where + ': "approach" must be milestone or controlled.');
      if (!TIME_PATTERN.test(target)) err(where + ': "target_time" must be a time like 45:00 or 1:38:00.');
      return {
        week: o.week,
        day: day,
        distance: checkText_(err, where + ' distance', o.distance, null, true),
        approach: B_RACE_APPROACHES.indexOf(o.approach) === -1 ? '' : o.approach,
        target: guard_(target),
        reason: checkText_(err, where + ' reason', o.reason, WORD_LIMITS.short, true)
      };
    });
    var key = function (week, day) { return week + ' ' + day; };
    var listed = {};
    bRaces.forEach(function (b) {
      if (listed[key(b.week, b.day)]) err('plan b_races lists week ' + b.week + ' ' + b.day + ' more than once.');
      listed[key(b.week, b.day)] = true;
    });
    var onPlan = {};
    bRaceDays.forEach(function (d) {
      onPlan[key(d.week, d.day)] = true;
      if (!listed[key(d.week, d.day)]) err(d.where + ' is a BRace day but plan b_races has no entry for week ' + d.week + ' ' + d.day + '.');
    });
    bRaces.forEach(function (b) {
      if (!onPlan[key(b.week, b.day)]) err('plan b_races has week ' + b.week + ' ' + b.day + ', but that day is not a BRace day.');
    });
  }
  plan.b_races = bRaces;
  plan.plan_type = PLAN_TYPES[ctx.planType] ? ctx.planType : '';

  // ---- plan type limits (template v8.3) ----
  var type = PLAN_TYPES[ctx.planType];
  if (type) {
    var tokenOf = function (d) { return String(d || '').split(' ')[0]; };
    var flat = [];
    weeks.forEach(function (w) {
      var label = 'Week ' + w.week;
      var tokens = w.days.map(tokenOf);
      tokens.forEach(function (t, j) {
        flat.push({ week: w.week, day: j, token: t });
        if (type.tokens && t && type.tokens.indexOf(t) === -1) {
          err(label + ', ' + DAY_NAMES[j] + ': ' + t + ' is not used in a ' + ctx.planType + ' plan (allowed: ' + type.tokens.join(', ') + ').');
        }
      });
      var runs = tokens.filter(function (t) { return RUN_TOKENS.indexOf(t) !== -1; }).length;
      var quality = tokens.filter(function (t) { return QUALITY_TOKENS.indexOf(t) !== -1; }).length;
      if (type.maxRunDays && runs > type.maxRunDays) err(label + ' has ' + runs + ' run days. A ' + ctx.planType + ' plan allows at most ' + type.maxRunDays + '.');
      if (type.maxQuality !== undefined && quality > type.maxQuality) {
        err(label + ' has ' + quality + ' Tempo or Interval sessions. A ' + ctx.planType + ' plan allows at most ' + type.maxQuality + ' a week.');
      }
      if (type.qualityFromWeek && quality > 0 && w.week < type.qualityFromWeek) {
        err(label + ' has a Tempo or Interval session. A ' + ctx.planType + ' plan has none before week ' + type.qualityFromWeek + '.');
      }
    });
    for (var k = 0; k + 1 < flat.length; k++) {
      var a = flat[k];
      var b = flat[k + 1];
      var where = 'Week ' + a.week + ', ' + DAY_NAMES[a.day] + ' and the next day';
      if (type.noBackToBackRuns && RUN_TOKENS.indexOf(a.token) !== -1 && RUN_TOKENS.indexOf(b.token) !== -1) {
        err(where + ' are both run days. A ' + ctx.planType + ' plan never has two run days in a row.');
      }
      if (type.noBackToBackQuality && QUALITY_TOKENS.indexOf(a.token) !== -1 && QUALITY_TOKENS.indexOf(b.token) !== -1) {
        err(where + ' are both Tempo or Interval. A ' + ctx.planType + ' plan never has them on consecutive days.');
      }
    }
  }

  // ---- brief compliance (prompt v6): one entry for each section the coach specified ----
  plan.brief_compliance = [];
  if (Array.isArray(ctx.coachSections)) {
    plan.brief_compliance = checkObjects_(err, 'plan brief_compliance', p.brief_compliance === undefined ? [] : p.brief_compliance, function (o, where) {
      checkSectionName_(err, where, o.section, names);
      var ok = COMPLIANCE_STATUSES.indexOf(o.status) !== -1;
      if (!ok) err(where + ': "status" must be followed or departed.');
      return { section: String(o.section || ''), status: ok ? o.status : '', how: checkText_(err, where + ' how', o.how, WORD_LIMITS.short, true) };
    });
    ctx.coachSections.forEach(function (name) {
      var entry = plan.brief_compliance.filter(function (c) { return c.section === name; })[0];
      var departed = plan.departures.some(function (d) { return d.section === name; });
      if (!entry) err('plan brief_compliance has no entry for "' + name + '", which the coach specified.');
      else if (entry.status === 'departed' && !departed) err('plan brief_compliance marks "' + name + '" as departed, but it is not listed under departures.');
      else if (entry.status === 'followed' && departed) err('plan brief_compliance marks "' + name + '" as followed, but it is listed under departures.');
    });
  }

  // ---- athlete summary (shown to the runner after the coach edits it) ----
  var athleteSummary = checkAthleteSummary_(err, data.athlete_summary, plan.phases);

  return { errors: errors, clean: { plan: plan, weeks: weeks, athleteSummary: athleteSummary } };
}

/**
 * The athlete_summary block (prompt v4 and later, and Explain my plan). Its phases must match planPhases
 * by name and weeks. Returns the clean summary, or null if it is missing.
 */
function checkAthleteSummary_(err, a, planPhases) {
  if (!isObject_(a)) {
    err('"athlete_summary" is missing or not an object. Build the prompt again with this tool (prompt v4 or later) and ask the AI again.');
    return null;
  }
  var healthCheck = function (where, text) {
    var hit = HEALTH_PATTERN.exec(String(text || ''));
    if (hit) err(where + ' contains the health word "' + hit[1] + '". Edit it and paste again.');
  };
  var athleteSummary = {
    intro: checkText_(err, 'athlete_summary intro', a.intro, WORD_LIMITS.summary_intro, true),
    goal: checkText_(err, 'athlete_summary goal', a.goal, WORD_LIMITS.summary_goal, true),
    phases: checkObjects_(err, 'athlete_summary phases', a.phases, function (o, where) {
      healthCheck(where, o.what_it_is_for);
      var match = planPhases.some(function (ph) { return ph.name === o.name && ph.weeks === String(o.weeks || '').trim(); });
      if (!match) err(where + ': "' + clip_(o.name) + '" weeks ' + clip_(o.weeks) + ' does not match a phase in "plan".');
      return {
        name: guard_(String(o.name || '')),
        weeks: checkText_(err, where + ' weeks', o.weeks, null, true),
        what: checkText_(err, where + ' what_it_is_for', o.what_it_is_for, WORD_LIMITS.summary_phase, true)
      };
    }),
    paces: checkText_(err, 'athlete_summary paces', a.paces, WORD_LIMITS.summary_paces, true),
    keyPoints: checkList_(err, 'athlete_summary key_points', a.key_points)
  };
  healthCheck('athlete_summary intro', a.intro);
  healthCheck('athlete_summary goal', a.goal);
  healthCheck('athlete_summary paces', a.paces);
  if (Array.isArray(a.key_points)) {
    if (a.key_points.length > MAX_KEY_POINTS) err('athlete_summary key_points has ' + a.key_points.length + ' items. The most allowed is ' + MAX_KEY_POINTS + '.');
    a.key_points.forEach(function (k, i) {
      var where = 'athlete_summary key_points item ' + (i + 1);
      healthCheck(where, k);
      var words = String(k || '').trim().split(/\s+/).filter(Boolean).length;
      if (words > WORD_LIMITS.summary_point) err(where + ' has ' + words + ' words. The limit is ' + WORD_LIMITS.summary_point + '.');
    });
  }
  if (athleteSummary.phases.length === 0) err('athlete_summary phases is empty.');
  return athleteSummary;
}

/** One day string: token, then a quantity (or Rest alone). */
function checkDay_(value, tokens, units) {
  if (typeof value !== 'string') return { error: 'must be text.', value: '' };
  var text = value.trim();
  if (text.length > DAY_STRING_CAP) return { error: '"' + clip_(text) + '" is longer than ' + DAY_STRING_CAP + ' characters.', value: '' };

  var space = text.indexOf(' ');
  var token = space === -1 ? text : text.slice(0, space);
  if (tokens.indexOf(token) === -1) {
    return { error: '"' + text + '" does not start with an allowed word (' + tokens.join(', ') + ').', value: '' };
  }
  if (token === 'Rest') {
    return text === 'Rest' ? { token: token, value: 'Rest' } : { error: '"' + text + '": Rest must be on its own.', value: '' };
  }
  if (space === -1) return { error: '"' + text + '" needs a quantity after ' + token + ', for example ' + token + ' 8km.', token: token, value: '' };

  var quantity = text.slice(space + 1);

  // Run/walk: "Easy 5x2min walk 2min" (template v8.3). The walk is not running time.
  var walk = 0;
  var walkMatch = /^(.*?)\s+walk\s+(\S+)$/.exec(quantity);
  if (walkMatch) {
    if (token !== 'Easy' && token !== 'Long') return { error: '"' + text + '": only Easy or Long runs can have walk breaks.', token: token, value: '' };
    var wm = /^(\d+(?:\.5)?)min$/.exec(walkMatch[2]);
    walk = wm ? Number(wm[1]) : 0;
    if (!wm || walk < 0.5 || walk > 5) {
      return { error: '"' + text + '": the walk must be whole or half minutes from 0.5 to 5, like walk 1min or walk 1.5min.', token: token, value: '' };
    }
    quantity = walkMatch[1];
  }
  var m = QUANTITY_PATTERN.exec(quantity);
  if (!m) {
    return { error: '"' + text + '": the quantity must be like 8km, 5mi, 25min, 3x10min or 6x400m.', token: token, value: '' };
  }

  // Race days keep the race's own distance (Race 10km for a miles runner is fine); other sessions match the runner
  var unitsApply = token !== 'Race' && token !== B_RACE_TOKEN;
  if (unitsApply && units === 'mile' && m[2] === 'km') {
    return { error: '"' + text + '" is in km but this runner uses miles. Write it in mi.', token: token, value: '' };
  }
  if (unitsApply && units === 'km' && m[2] === 'mi') {
    return { error: '"' + text + '" is in miles but this runner uses km. Write it in km.', token: token, value: '' };
  }

  var km = 0;
  var minutes = 0;
  var reps = 0;
  if (m[1]) {
    var n = Number(m[1]);
    if (!(n > 0)) return { error: '"' + text + '": the number must be more than 0.', token: token, value: '' };
    if (m[2] === 'km') km = n;
    else if (m[2] === 'mi') km = n * KM_PER_MILE;
    else minutes = n;
  } else {
    reps = Number(m[3]);
    var each = Number(m[4]);
    if (!(reps > 0) || !(each > 0)) return { error: '"' + text + '": the numbers must be more than 0.', token: token, value: '' };
    if (m[5] === 'min') minutes = reps * each;
    else km = reps * each / 1000;
  }

  if (km > MAX_SESSION_KM) return { error: '"' + text + '" is over the ' + MAX_SESSION_KM + ' km (about 28 mi) limit for one session.', token: token, value: '' };
  if (minutes > MAX_SESSION_MIN) return { error: '"' + text + '" is over the ' + MAX_SESSION_MIN + ' minute limit for one session.', token: token, value: '' };
  if (reps > MAX_REPS) return { error: '"' + text + '" is over the ' + MAX_REPS + ' rep limit.', token: token, value: '' };
  if (walk && !(m[3] && m[5] === 'min')) {
    return { error: '"' + text + '": a walk break needs repeated runs in minutes, like Easy 5x2min walk 2min.', token: token, value: '' };
  }

  // Minutes-based sessions: running time, the whole session with walks, and the longest continuous run
  var inMinutes = (m[1] && m[2] === 'min') || (m[3] && m[5] === 'min');
  return {
    token: token,
    value: text,
    sessionMinutes: inMinutes ? minutes + (reps > 1 ? (reps - 1) * walk : 0) : null,
    longestRun: inMinutes ? (m[3] ? Number(m[4]) : Number(m[1])) : null
  };
}

/** A string within its word limit and the hard cap, formula-guarded. Required strings must not be empty. */
function checkText_(err, where, value, wordLimit, required) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') { err(where + ' must be text.'); return ''; }
  var text = value.trim();
  if (required && !text) err(where + ' is missing.');
  if (text.length > HARD_TEXT_CAP) err(where + ' is longer than ' + HARD_TEXT_CAP + ' characters.');
  if (wordLimit) {
    var words = text ? text.split(/\s+/).length : 0;
    if (words > wordLimit) err(where + ' has ' + words + ' words. The limit is ' + wordLimit + '.');
  }
  return guard_(text);
}

/** A list of short strings, each formula-guarded. */
function checkList_(err, where, value) {
  if (!Array.isArray(value)) { err(where + ' must be a list.'); return []; }
  if (value.length > MAX_LIST_ITEMS) err(where + ' has more than ' + MAX_LIST_ITEMS + ' items.');
  return value.map(function (item, i) {
    if (typeof item !== 'string') { err(where + ' item ' + (i + 1) + ' must be text.'); return ''; }
    if (item.length > HARD_TEXT_CAP) err(where + ' item ' + (i + 1) + ' is longer than ' + HARD_TEXT_CAP + ' characters.');
    return guard_(item.trim());
  });
}

/** A list of objects, each checked by fn(object, where). Returns the checked objects. */
function checkObjects_(err, where, value, fn) {
  if (!Array.isArray(value)) { err(where + ' must be a list.'); return []; }
  if (value.length > MAX_LIST_ITEMS) err(where + ' has more than ' + MAX_LIST_ITEMS + ' items.');
  var out = [];
  value.forEach(function (o, i) {
    var label = where + ' ' + (i + 1);
    if (!isObject_(o)) { err(label + ' must be an object.'); return; }
    out.push(fn(o, label));
  });
  return out;
}

function checkSectionName_(err, where, value, names) {
  if (names.indexOf(value) === -1) err(where + ': section "' + clip_(value) + '" is not a Brief section name.');
}

/** Text that cannot run as a formula. */
function guard_(text) {
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

function isObject_(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function clip_(v) {
  var s = String(v);
  return s.length > 40 ? s.slice(0, 40) + '...' : s;
}

// ---------------------------------------------------------------------------
// Writing the two tabs. Nothing else in the sheet is touched.
// ---------------------------------------------------------------------------

function freshTab_(ss, name) {
  var sheet = ss.getSheetByName(name);
  if (sheet) {
    sheet.clear();
    return sheet;
  }
  return ss.insertSheet(name, ss.getSheets().length);
}

/** Mirrors the Plan tab's columns: A week, C phase, D 7, E:K days, U:V notes, W rationale. O to T and X stay blank. */
function writeProposalTab_(ss, clean, version, stamp, expected) {
  var sheet = freshTab_(ss, TAB_PROPOSAL);
  var WIDTH = 26; // A to Z
  var row = function (cells) {
    var out = [];
    for (var i = 0; i < WIDTH; i++) out.push(cells[i] === undefined ? '' : cells[i]);
    return out;
  };
  var col = function (letter) { return letter.charCodeAt(0) - 65; };

  var top = [
    ['AI proposal'],
    ['Prompt version: ' + version],
    ['Imported: ' + stamp],
    ['This is an AI proposal for the coach to review. Nothing here is live until copied into the Plan tab.'],
    ['Column Z holds the AI\'s estimated weekly totals. The Plan tab recalculates the real totals.'],
    ['Plan start ' + expected.planStart + ', race day ' + expected.raceDate + ', ' + clean.weeks.length + ' weeks.'],
    ['Use "Accept into Plan" on the Plan Proposal page to copy this into the Plan tab. Locked rows are never changed.']
  ];
  sheet.getRange(1, 1, top.length, WIDTH).setValues(top.map(row));

  var header = {};
  header[col('A')] = 'Week';
  header[col('C')] = 'Phase';
  header[col('D')] = 'Microcycle days';
  for (var d = 0; d < 7; d++) header[col('E') + d] = 'Day ' + (d + 1);
  header[col('U')] = 'Note for athlete';
  header[col('V')] = 'Coach notes (private)';
  header[col('W')] = 'Rationale';
  header[col('Y')] = 'Based on';
  header[col('Z')] = 'AI target total (runner\'s units)';
  sheet.getRange(9, 1, 1, WIDTH).setValues([row(header)]);

  var body = clean.weeks.map(function (w) {
    var cells = {};
    cells[col('A')] = w.week;
    cells[col('C')] = w.phase;
    cells[col('D')] = 7;
    for (var i = 0; i < 7; i++) cells[col('E') + i] = w.days[i];
    cells[col('U')] = w.note_for_athlete;
    cells[col('V')] = w.coach_note;
    cells[col('W')] = w.rationale;
    cells[col('Y')] = w.based_on;
    cells[col('Z')] = w.target_total;
    return row(cells);
  });

  if (body.length) {
    // Text columns as plain text so nothing is reinterpreted
    sheet.getRange(10, col('C') + 1, body.length, 1).setNumberFormat('@');
    sheet.getRange(10, col('E') + 1, body.length, 7).setNumberFormat('@');
    sheet.getRange(10, col('U') + 1, body.length, 5).setNumberFormat('@');
    sheet.getRange(10, 1, body.length, WIDTH).setValues(body);
    sheet.getRange(10, col('W') + 1, body.length, 1).setWrap(true);
  }

  sheet.getRange(1, 1).setFontWeight('bold').setFontSize(14);
  sheet.getRange(7, 1).setFontWeight('bold').setFontColor('#b91c1c');
  sheet.getRange(9, 1, 1, WIDTH).setFontWeight('bold').setBackground('#e5e7eb');
  sheet.setFrozenRows(9);
  sheet.setColumnWidth(col('W') + 1, 400);
  sheet.setColumnWidths(col('U') + 1, 2, 260);
}

/** The plan explained against the coach's brief. Departures first, because they need a decision. */
function writeRationaleTab_(ss, clean, version, stamp) {
  var sheet = freshTab_(ss, TAB_RATIONALE);
  var plan = clean.plan;
  var rows = [
    ['AI rationale', ''],
    ['Prompt version', version],
    ['Imported', stamp],
    ['', plan.explained
      ? 'Rewritten by Explain my plan from your Plan tab. It explains your plan, so there are no departures or choices.'
      : 'Read the departures first: they are where the AI did something different from your brief.']
  ];
  var section = function (title, items) {
    rows.push(['', '']);
    if (items.length === 0) {
      rows.push([title, 'None']);
      return;
    }
    items.forEach(function (item, i) { rows.push([i === 0 ? title : '', item]); });
  };

  var view = plan.goal_view.replace('_', ' ');
  if (!plan.explained) {
    section('Departures from your brief', plan.departures.map(function (d) { return d.section + ': ' + d.what + ' Why: ' + d.why; }));
    section('What the AI chose', plan.choices.map(function (c) { return c.section + ': ' + c.choice + ' Reason: ' + c.reason; }));
  }
  section('How the plan follows your brief', [plan.follows_brief]);
  section('Goal view', [view.charAt(0).toUpperCase() + view.slice(1) + '. ' + plan.goal_view_reason]);
  section('Phases', plan.phases.map(function (ph) { return ph.name + ' (weeks ' + ph.weeks + '): ' + ph.rationale; }));
  if (!plan.explained) section('B races', (plan.b_races || []).map(function (b) {
    return 'Week ' + b.week + ' ' + b.day + ', ' + b.distance + ': ' + b.approach + ', target ' + b.target + '. ' + b.reason;
  }));
  if (plan.plan_type) section('Plan type', [plan.plan_type]);
  if ((plan.brief_compliance || []).length) {
    section('Brief compliance', plan.brief_compliance.map(function (c) { return c.section + ': ' + c.status + '. ' + c.how; }));
  }
  if (plan.plan_type === 'Run/Walk') {
    section('Longest continuous run by week', [clean.weeks.map(function (w) {
      return 'Week ' + w.week + ': ' + (w.longestRun === null ? 'none' : w.longestRun + ' min');
    }).join(', ')]);
  }
  if (!plan.explained) section('Answers to your questions', plan.answers_to_questions.map(function (a) { return 'Q: ' + a.question + '\nA: ' + a.answer; }));
  section('Assumptions', plan.assumptions);

  var range = sheet.getRange(1, 1, rows.length, 2);
  range.setNumberFormat('@');
  range.setValues(rows);
  range.setWrap(true).setVerticalAlignment('top');
  sheet.getRange(1, 1).setFontWeight('bold').setFontSize(14);
  sheet.getRange(1, 1, rows.length, 1).setFontWeight('bold');
  sheet.setColumnWidth(1, 240);
  sheet.setColumnWidth(2, 640);
}

/**
 * The athlete-facing summary: A section, B AI draft, C the coach's final words (what Publish uses).
 * Column C is kept wherever it already has text, so re-importing never overwrites the coach's edits.
 * Returns how many rows kept the coach's existing words.
 */
function writeSummaryTab_(ss, summary, version, stamp, overwrite) {
  var existing = {};
  var sheet = ss.getSheetByName(TAB_SUMMARY);
  if (sheet && !overwrite) {
    sheet.getDataRange().getValues().forEach(function (row) {
      var label = String(row[0] || '').trim();
      if (SUMMARY_ROWS.indexOf(label) !== -1 && String(row[2] || '').trim() !== '') existing[label] = String(row[2]);
    });
  }

  var drafts = {
    'About your plan': summary.intro,
    'Your goal': summary.goal,
    'How the plan is built': summary.phases.map(function (ph) { return ph.name + ' (weeks ' + ph.weeks + '): ' + ph.what; }).join('\n'),
    'Using your paces': summary.paces,
    'Key points': summary.keyPoints.map(function (k) { return '- ' + k; }).join('\n'),
    'A note from your coach': ''
  };

  var kept = 0;
  var rows = SUMMARY_ROWS.map(function (label) {
    var final = existing[label];
    if (final !== undefined) kept++;
    return [label, drafts[label], final !== undefined ? final : drafts[label]];
  });

  sheet = freshTab_(ss, TAB_SUMMARY);
  var top = [
    ['Athlete summary', '', ''],
    ['Prompt version', version, ''],
    ['Imported', stamp, ''],
    ['', overwrite
      ? 'Rewritten by Explain my plan: columns B and C both hold the new text. Column C is what the athlete sees; edit it before publishing.'
      : 'Column C is what the athlete sees. Edit it before publishing. Re-importing refreshes column B only; column C keeps your words.', ''],
    ['Section', 'AI draft', 'Final (shown to the athlete)']
  ];
  var all = top.concat(rows);
  var range = sheet.getRange(1, 1, all.length, 3);
  range.setNumberFormat('@');
  range.setValues(all);
  range.setWrap(true).setVerticalAlignment('top');
  sheet.getRange(1, 1).setFontWeight('bold').setFontSize(14);
  sheet.getRange(5, 1, 1, 3).setFontWeight('bold').setBackground('#e5e7eb');
  sheet.getRange(6, 1, rows.length, 1).setFontWeight('bold');
  sheet.getRange(6, 2, rows.length, 1).setFontColor('#6b7280');
  sheet.getRange(6, 3, rows.length, 1).setBackground('#fff9c4').setFontColor('#1d4ed8');
  sheet.setColumnWidth(1, 200);
  sheet.setColumnWidth(2, 420);
  sheet.setColumnWidth(3, 420);
  sheet.setFrozenRows(5);
  return kept;
}

// ---------------------------------------------------------------------------
// Prompt file, dates, log
// ---------------------------------------------------------------------------

/** The prompt text, stored in the project as the HTML file PlanProposalPrompt. */
function readPromptTemplate_() {
  return HtmlService.createHtmlOutputFromFile(PROMPT_FILE).getContent();
}

function promptVersion_(template) {
  var first = String(template || '').split(/\r?\n/)[0].trim();
  return first || 'unknown';
}

function utcDate_(y, m, d) {
  return new Date(Date.UTC(y, m, d));
}

/** yyyy-mm-dd or dd/mm/yyyy to a UTC midnight date, or null. */
function parseDate_(text) {
  var s = String(text || '').trim();
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  var date = null;
  if (m) date = utcDate_(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) date = utcDate_(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return date && !isNaN(date.getTime()) ? date : null;
}

/** Monday-start weeks from start (a Monday) up to and including the week containing raceDay. */
function weeksBetween_(start, raceDay) {
  var days = Math.round((raceDay.getTime() - start.getTime()) / 86400000);
  if (days < 0) return 0;
  return Math.floor(days / 7) + 1;
}

function isoDate_(date) {
  return date.toISOString().slice(0, 10);
}

function formatLongDate_(date) {
  return Utilities.formatDate(date, 'UTC', 'EEEE d MMMM yyyy') + ' (' + isoDate_(date) + ')';
}

/** Time, sheet ID, action, prompt version, result code. Never answers or reply text. */
function log_(sheetId, action, version, code) {
  try {
    getLogSheet_().appendRow([new Date(), sheetId, action, version, code]);
  } catch (err) {
    // Logging must never break the tool
  }
}

function getLogSheet_() {
  var folder = DriveApp.getFolderById(folderId_());
  var files = folder.getFilesByName(LOG_SHEET_NAME);
  while (files.hasNext()) {
    var file = files.next();
    if (!file.isTrashed()) return SpreadsheetApp.openById(file.getId()).getSheets()[0];
  }
  var created = SpreadsheetApp.create(LOG_SHEET_NAME);
  DriveApp.getFileById(created.getId()).moveTo(folder);
  var sheet = created.getSheets()[0];
  sheet.appendRow(['Time', 'Sheet ID', 'Action', 'Prompt version', 'Result']);
  sheet.setFrozenRows(1);
  return sheet;
}

// ---------------------------------------------------------------------------
// testValidator: run from the editor. Made-up replies only, no athlete data.
// ---------------------------------------------------------------------------

function testValidator() {
  var ctx = {
    tokens: ['Easy', 'Steady', 'Tempo', 'Interval', 'Long', 'Race', 'Cross', 'Strength', 'Rest', 'BRace'],
    phases: ['Base', 'Build', 'Peak', 'Taper', 'Race', 'Recovery'],
    weeksExpected: 3,
    briefSections: BRIEF_SECTIONS.map(function (b) { return b.name; }),
    aiSections: ['Phase structure', 'How to apply the paces'],
    questionsCount: 1,
    units: 'km'
  };
  var milesCtx = Object.assign({}, ctx, { units: 'mile' });

  var good = function () {
    return {
      plan: {
        departures: [],
        choices: [
          { section: 'Phase structure', choice: 'Build then race.', reason: 'Short window.' },
          { section: 'How to apply the paces', choice: 'Slow end of each range.', reason: 'Recent baseline.' }
        ],
        follows_brief: 'Keeps to four runs a week as the firm rules ask.',
        goal_view: 'achievable',
        goal_view_reason: 'Baseline supports the goal.',
        phases: [{ name: 'Build', weeks: '1-2', rationale: 'Build volume.' }, { name: 'Race', weeks: '3', rationale: 'Race week.' }],
        answers_to_questions: [{ question: 'Long run on Saturday?', answer: 'Yes in week 2.' }],
        assumptions: ['Runs on Sundays']
      },
      athlete_summary: {
        intro: 'A short plan to get you to race day ready.',
        goal: 'Your goal is achievable with steady work.',
        phases: [{ name: 'Build', weeks: '1-2', what_it_is_for: 'Builds your volume.' }, { name: 'Race', weeks: '3', what_it_is_for: 'Fresh for race day.' }],
        paces: 'Start at the slow end of each range.',
        key_points: ['Rest days matter.', 'Warm up before tempo days.']
      },
      weeks: [
        { week: 1, phase: 'Build', days: ['Rest', 'Easy 8km', 'Rest', 'Tempo 3x10min', 'Rest', 'Cross 45min', 'Long 16km'], target_total_km: 32, note_for_athlete: 'Nice start.', coach_note: 'Watch volume.', rationale: 'Based on current volume.', based_on: ['weekly_volume'] },
        { week: 2, phase: 'Build', days: ['Rest', 'Easy 8km', 'Rest', 'Interval 6x400m', 'Strength 60min', 'Rest', 'Long 18km'], target_total_km: 34, note_for_athlete: 'Keep going.', coach_note: '', rationale: 'Steady build.', based_on: ['days_available', 'time_weekday'] },
        { week: 3, phase: 'Race', days: ['Rest', 'Easy 5km', 'Rest', 'Steady 4km', 'Rest', 'Rest', 'Race 21.1km'], target_total_km: 30, note_for_athlete: 'Race week, enjoy it.', coach_note: '', rationale: 'Taper into race.', based_on: ['goal_race_date'] }
      ]
    };
  };
  var withDay = function (week, day, value) { var r = good(); r.weeks[week].days[day] = value; return r; };
  // The same reply for a miles runner: every km distance written in mi
  var goodMiles = function () {
    var r = good();
    r.weeks.forEach(function (w) { w.days = w.days.map(function (d) { return d.replace(/km$/, 'mi'); }); });
    return r;
  };
  var milesWithDay = function (week, day, value) { var r = goodMiles(); r.weeks[week].days[day] = value; return r; };
  // Run/Walk: three weeks of run/walk, Race on Sunday of week 3
  var rwCtx = Object.assign({}, ctx, { planType: 'Run/Walk' });
  var goodRW = function () {
    var r = good();
    r.weeks[0].days = ['Rest', 'Easy 5x2min walk 2min', 'Rest', 'Strength 30min', 'Easy 5x2min walk 2min', 'Rest', 'Rest'];
    r.weeks[1].days = ['Rest', 'Easy 4x4min walk 1min', 'Rest', 'Strength 30min', 'Easy 2x10min walk 2min', 'Rest', 'Rest'];
    r.weeks[2].days = ['Rest', 'Easy 2x12min walk 3min', 'Rest', 'Strength 30min', 'Rest', 'Rest', 'Race 5km'];
    return r;
  };
  var rwWithDay = function (week, day, value) { var r = goodRW(); r.weeks[week].days[day] = value; return r; };
  var complianceCtx = Object.assign({}, ctx, { coachSections: ['Firm rules'] });
  var withCompliance = function (status) { var r = good(); r.plan.brief_compliance = [{ section: 'Firm rules', status: status, how: 'Four runs a week throughout.' }]; return r; };
  // A B race on Sunday of week 2, with its b_races entry
  var withBRace = function (patch) {
    var r = withDay(1, 6, 'BRace 10km');
    r.plan.b_races = [{ week: 2, day: 'Sun', distance: '10km', approach: 'milestone', target_time: '45:00', reason: 'Checks progress before the taper.' }];
    if (patch) patch(r);
    return r;
  };

  var cases = [
    ['Good reply', good(), null],
    ['Good reply in a code fence', '```json\n' + JSON.stringify(good()) + '\n```', null],
    ['Extra keys are ignored', (function () { var r = good(); r.extra = 1; r.weeks[0].extra = 'x'; return r; })(), null],
    ['Formula text is guarded, not rejected', (function () { var r = good(); r.weeks[0].rationale = '=1+1'; return r; })(), null],
    ['Miles reply for a miles runner', goodMiles(), null, milesCtx],
    ['27mi is inside the limit', milesWithDay(1, 6, 'Long 27mi'), null, milesCtx],
    ['km for a miles runner is refused', milesWithDay(0, 1, 'Easy 8km'), 'this runner uses miles', milesCtx],
    ['mi for a km runner is refused', withDay(0, 1, 'Easy 5mi'), 'this runner uses km'],
    ['Race in km for a miles runner is accepted', milesWithDay(2, 6, 'Race 10km'), null, milesCtx],
    ['Race in miles for a km runner is accepted', withDay(2, 6, 'Race 13.1mi'), null],
    ['Not JSON', 'Here is your plan: {', 'not valid JSON'],
    ['Jog is not a token', withDay(0, 1, 'Jog 8km'), 'Week 1, Tuesday'],
    ['Missing space', withDay(0, 1, 'Easy8km'), 'does not start with an allowed word'],
    ['Rest with a quantity', withDay(0, 0, 'Rest 1day'), 'Rest must be on its own'],
    ['Bad quantity', withDay(0, 1, 'Easy 8 km'), 'the quantity must be like'],
    ['Over 45 km', withDay(0, 6, 'Long 50km'), 'over the 45 km'],
    ['Over 28 mi', milesWithDay(0, 6, 'Long 30mi'), 'over the 45 km', milesCtx],
    ['Over 240 min', withDay(0, 3, 'Tempo 5x50min'), 'over the 240 minute'],
    ['Over 40 reps', withDay(0, 3, 'Interval 41x200m'), 'over the 40 rep'],
    ['Six days', (function () { var r = good(); r.weeks[0].days.pop(); return r; })(), 'exactly 7 entries'],
    ['Missing week', (function () { var r = good(); r.weeks.splice(1, 1); return r; })(), 'should be 2'],
    ['Wrong week count', (function () { var r = good(); r.weeks.pop(); return r; })(), 'the prompt asked for 3'],
    ['Unknown phase', (function () { var r = good(); r.weeks[0].phase = 'Speed'; return r; })(), 'not a phase on the Lists tab'],
    ['Race before the last week', withDay(0, 6, 'Race 10km'), 'only allowed in the last week'],
    ['Health word in note', (function () { var r = good(); r.weeks[1].note_for_athlete = 'Ease the adductor.'; return r; })(), 'health word "adductor"'],
    ['A departure with a reason is accepted', (function () { var r = good(); r.plan.departures = [{ section: 'Firm rules', what: 'Five runs in week 2.', why: 'Race preparation.' }]; return r; })(), null],
    ['Departure with an unknown section', (function () { var r = good(); r.plan.departures = [{ section: 'Speed', what: 'x', why: 'y' }]; return r; })(), 'is not a Brief section name'],
    ['Missing choice for an AI section', (function () { var r = good(); r.plan.choices.pop(); return r; })(), 'no entry for "How to apply the paces"'],
    ['No answers when a question was asked', (function () { var r = good(); r.plan.answers_to_questions = []; return r; })(), 'answers_to_questions is empty'],
    ['follows_brief over 80 words', (function () { var r = good(); r.plan.follows_brief = new Array(90).join('word '); return r; })(), 'The limit is 80'],
    ['v3 reply (no athlete summary) is refused', (function () { var r = good(); delete r.athlete_summary; return r; })(), '"athlete_summary" is missing'],
    ['Health word in the athlete summary', (function () { var r = good(); r.athlete_summary.paces = 'Go easy on the knee.'; return r; })(), 'athlete_summary paces contains the health word "knee"'],
    ['Health word in a key point', (function () { var r = good(); r.athlete_summary.key_points.push('Stretch the calf.'); return r; })(), 'key_points item 3 contains the health word "calf"'],
    ['Too many key points', (function () { var r = good(); r.athlete_summary.key_points = ['a', 'b', 'c', 'd', 'e', 'f']; return r; })(), 'The most allowed is 5'],
    ['Summary phase not in the plan', (function () { var r = good(); r.athlete_summary.phases[0].weeks = '1-3'; return r; })(), 'does not match a phase in "plan"'],
    ['Summary intro over 80 words', (function () { var r = good(); r.athlete_summary.intro = new Array(90).join('word '); return r; })(), 'The limit is 80'],
    ['v2 reply is refused', (function () { var r = good(); delete r.plan.follows_brief; delete r.plan.choices; delete r.plan.departures; r.plan.key_insight = 'v2'; return r; })(), 'follows_brief is missing'],
    ['Bad goal view', (function () { var r = good(); r.plan.goal_view = 'easy'; return r; })(), 'goal_view must be one of'],
    ['Missing plan', { weeks: [] }, '"plan" is missing'],
    ['B race with its entry', withBRace(), null],
    ['Empty b_races with no BRace days', (function () { var r = good(); r.plan.b_races = []; return r; })(), null],
    ['BRace in miles for a km runner is accepted', withBRace(function (r) { r.weeks[1].days[6] = 'BRace 6.2mi'; }), null],
    ['BRace day with no entry', withBRace(function (r) { r.plan.b_races = []; }), 'is a BRace day but plan b_races has no entry'],
    ['BRace day with b_races missing', withBRace(function (r) { delete r.plan.b_races; }), 'is a BRace day but plan b_races has no entry'],
    ['Entry for a day that is not a BRace day', withBRace(function (r) { r.plan.b_races[0].day = 'Sat'; }), 'that day is not a BRace day'],
    ['Same B race listed twice', withBRace(function (r) { r.plan.b_races.push(r.plan.b_races[0]); }), 'more than once'],
    ['Bad approach', withBRace(function (r) { r.plan.b_races[0].approach = 'hard'; }), '"approach" must be milestone or controlled'],
    ['Bad target time', withBRace(function (r) { r.plan.b_races[0].target_time = 'about 45 min'; }), '"target_time" must be a time'],
    ['Day written in full', withBRace(function (r) { r.plan.b_races[0].day = 'Sunday'; }), '"day" must be one of'],
    ['Race used for a B race', withDay(1, 6, 'Race 10km'), 'write it as BRace'],
    ['Race on race day (Sunday)', good(), null, Object.assign({}, ctx, { raceDay: 6 })],
    ['Race on the wrong day', good(), 'Race must be on race day, Friday', Object.assign({}, ctx, { raceDay: 4 })],
    ['No Race in the last week', withDay(2, 6, 'Rest'), 'The last week needs Race on race day', Object.assign({}, ctx, { raceDay: 6 })],
    ['Health word "joints" in a key point', (function () { var r = good(); r.athlete_summary.key_points.push('Listen to your joints.'); return r; })(), 'health word "joints"'],
    ['"Welcome back" is not a health word', (function () { var r = good(); r.athlete_summary.intro = 'Welcome back to running.'; return r; })(), null],
    // v6: run/walk, plan types, brief compliance
    ['Run/Walk reply', goodRW(), null, rwCtx],
    ['Half-minute walk', rwWithDay(0, 1, 'Easy 8x1min walk 1.5min'), null, rwCtx],
    ['Interval in a Run/Walk plan', rwWithDay(1, 1, 'Interval 6x400m'), 'is not used in a Run/Walk plan', rwCtx],
    ['Long in a Run/Walk plan', rwWithDay(1, 4, 'Long 30min'), 'is not used in a Run/Walk plan', rwCtx],
    ['Two run days in a row', rwWithDay(0, 2, 'Easy 4x3min walk 1min'), 'are both run days', rwCtx],
    ['Sunday to Monday run days', (function () { var r = goodRW(); r.weeks[0].days[6] = 'Easy 20min'; r.weeks[1].days[0] = 'Easy 20min'; return r; })(), 'are both run days', rwCtx],
    ['Four run days', (function () { var r = goodRW(); r.weeks[1].days = ['Easy 10min', 'Rest', 'Easy 10min', 'Rest', 'Easy 10min', 'Rest', 'Easy 10min']; return r; })(), 'allows at most 3', rwCtx],
    ['Walk of a quarter minute', rwWithDay(0, 1, 'Easy 5x2min walk 0.25min'), 'whole or half minutes', rwCtx],
    ['Walk on a Tempo', withDay(0, 3, 'Tempo 3x10min walk 1min'), 'only Easy or Long runs can have walk breaks'],
    ['Walk without repeats', withDay(0, 1, 'Easy 20min walk 1min'), 'a walk break needs repeated runs'],
    ['Foundation: quality in week 1', good(), 'none before week 4', Object.assign({}, ctx, { planType: 'Foundation' })],
    ['Development: quality on consecutive days', withDay(1, 4, 'Tempo 20min'), 'are both Tempo or Interval', Object.assign({}, ctx, { planType: 'Development' })],
    ['Compliance missing', good(), 'no entry for "Firm rules"', complianceCtx],
    ['Compliance followed', withCompliance('followed'), null, complianceCtx],
    ['Departed but not in departures', withCompliance('departed'), 'not listed under departures', complianceCtx],
    ['Followed but in departures', (function () { var r = withCompliance('followed'); r.plan.departures = [{ section: 'Firm rules', what: 'x', why: 'y' }]; return r; })(), 'listed under departures', complianceCtx]
  ];

  var passed = 0;
  var lines = [];
  cases.forEach(function (c) {
    var text = typeof c[1] === 'string' ? c[1] : JSON.stringify(c[1]);
    var parsed = parseReply_(text);
    var errors = parsed.error ? [parsed.error] : validateReply_(parsed.data, c[3] || ctx).errors;
    var ok = c[2] === null ? errors.length === 0 : errors.some(function (e) { return e.indexOf(c[2]) !== -1; });
    if (ok) passed++;
    lines.push((ok ? 'PASS  ' : 'FAIL  ') + c[0] + (ok ? '' : '  -> ' + (errors.join(' | ') || 'no errors')));
  });

  // Explain my plan replies
  var explainCtx = { weeks: [1, 2, 3], phases: [{ name: 'Build', weeks: '1-2' }, { name: 'Race', weeks: '3' }] };
  var goodExplain = function () {
    return {
      plan: {
        follows_brief: 'Run/walk throughout as the firm rules ask.', goal_view: 'achievable', goal_view_reason: 'The baseline supports it.',
        phases: [{ name: 'Build', weeks: '1-2', rationale: 'Builds running time.' }, { name: 'Race', weeks: '3', rationale: 'Race week.' }],
        assumptions: []
      },
      athlete_summary: good().athlete_summary,
      weeks: [1, 2, 3].map(function (n) { return { week: n, note_for_athlete: 'A steady week.', rationale: 'Longest continuous run ' + (n * 2) + ' min.' }; })
    };
  };
  [
    ['Explain: good reply', goodExplain(), null],
    ['Explain: sessions in the reply', (function () { var r = goodExplain(); r.weeks[0].days = ['Rest']; return r; })(), 'contains sessions'],
    ['Explain: phases differ from the Plan tab', (function () { var r = goodExplain(); r.plan.phases[0].weeks = '1-3'; return r; })(), 'must be exactly: Build 1-2, Race 3'],
    ['Explain: week numbers out of step', (function () { var r = goodExplain(); r.weeks[1].week = 4; return r; })(), 'should be 2'],
    ['Explain: health word in a note', (function () { var r = goodExplain(); r.weeks[2].note_for_athlete = 'Rest the knee.'; return r; })(), 'health word "knee"'],
    ['Explain: summary phase not in the plan', (function () { var r = goodExplain(); r.athlete_summary.phases[1].weeks = '4'; return r; })(), 'does not match a phase']
  ].forEach(function (c) {
    var errs = validateExplain_(parseReply_(JSON.stringify(c[1])).data, explainCtx).errors;
    var ok = c[2] === null ? errs.length === 0 : errs.some(function (e) { return e.indexOf(c[2]) !== -1; });
    cases.push(c);
    if (ok) passed++;
    lines.push((ok ? 'PASS  ' : 'FAIL  ') + c[0] + (ok ? '' : '  -> ' + (errs.join(' | ') || 'no errors')));
  });

  var guarded = validateReply_(parseReply_(JSON.stringify(cases[3][1])).data, ctx).clean.weeks[0].rationale;
  var guardOk = guarded === "'=1+1";
  lines.push((guardOk ? 'PASS  ' : 'FAIL  ') + 'Formula guard adds an apostrophe');
  if (guardOk) passed++;

  lines.push(passed + ' of ' + (cases.length + 1) + ' passed');
  Logger.log(lines.join('\n'));
  return { passed: passed, total: cases.length + 1, lines: lines };
}

/**
 * UpgradeTemplateV8_3.gs - one-off patch on top of v8.1 or later: run/walk sessions and the Plan type
 * setting (SPEC-PlanProposal-v6.md, section 5). Run in the Plan Intake project, then delete this file.
 *
 * HOW TO RUN (signed in as runalcester@gmail.com)
 * 1. Open the Plan Intake project. Delete any old UpgradeTemplateV8_x file if still there.
 * 2. + > Script, name it UpgradeTemplateV8_3, paste this whole file, Save.
 * 3. The template: choose `upgradeTemplateToV8_3` and click Run. Check the Execution log.
 * 4. An athlete sheet made before v8.3 (optional): paste its link or ID into V83_ATHLETE_SHEET below,
 *    Save, choose `upgradeAthleteSheetToV8_3` and Run. Repeat for each sheet you want upgraded.
 *    If it stops on "not the expected formula", run `checkAthleteSheetV8_3` (read-only) and send the log.
 * 5. Delete the UpgradeTemplateV8_3 file. No redeploy is needed.
 *
 * WHAT IT DOES (to the template or the one athlete sheet)
 * - Checks everything first, then makes a backup copy ("... (backup before v8.3)") in the same folder.
 * - Plan tab X10:AQ33 (the distance and minutes behind the weekly totals): each day cell is read
 *   without its walk part, so "Easy 5x2min walk 2min" counts as 10 minutes of running.
 * - Lists tab: a new "Plan type" column (Run/Walk, Foundation, Development, Performance).
 * - Brief tab: a new "Plan type" setting under the warm-up setting, with a drop-down.
 * - ReadMe: v8.3, and the session-format line mentions run/walk.
 * Refuses to run before v8.1, if the Brief already has a Plan type row, or if a Plan formula is not
 * the one expected.
 */

var V83_ATHLETE_SHEET = ''; // for upgradeAthleteSheetToV8_3 only: the athlete sheet's link or ID

var V83_PLAN_TYPES = ['Run/Walk', 'Foundation', 'Development', 'Performance'];
var V83_DAY_COLUMNS = ['E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N']; // Plan day 1 to day 10
var V83_FIRST_ROW = 10;
var V83_ROWS = 24;
var V83_FIRST_COL = 24; // X: X:AG distance, AH:AQ minutes
var V83_COLS = 20;
var V83_WARMUP = 'Warm-up and cool-down (minutes each)';

function upgradeTemplateToV8_3() {
  var id = PropertiesService.getScriptProperties().getProperty('TEMPLATE_ID');
  if (!id) throw new Error('No TEMPLATE_ID Script Property. Run this in the Plan Intake project.');
  upgradeV83_(id, 'Template');
}

function upgradeAthleteSheetToV8_3() {
  var text = String(V83_ATHLETE_SHEET || '').trim();
  var match = /\/d\/([a-zA-Z0-9_-]{20,})/.exec(text) || /^([a-zA-Z0-9_-]{20,})$/.exec(text);
  if (!match) throw new Error('Paste the athlete sheet link or ID into V83_ATHLETE_SHEET at the top of this file, Save, then run again.');
  upgradeV83_(match[1], 'Athlete sheet');
}

function upgradeV83_(id, what) {
  var file = DriveApp.getFileById(id);
  var ss = SpreadsheetApp.openById(id);
  var plan = ss.getSheetByName('Plan');
  var brief = ss.getSheetByName('Brief');
  var lists = ss.getSheetByName('Lists');
  var readme = ss.getSheetByName('ReadMe');
  if (!plan || !brief || !lists) throw new Error(what + ' is missing a Plan, Brief or Lists tab. Nothing changed.');

  // Check everything before changing anything
  var warmRow = rowWithLabel_(brief, V83_WARMUP);
  if (!warmRow) throw new Error(what + ' is not on v8.1 or later (no warm-up setting on the Brief). Nothing changed.');
  if (rowWithLabel_(brief, 'Plan type')) throw new Error(what + ' already has a Plan type setting. v8.3 is already applied. Nothing changed.');
  var settingsRow = rowWithLabel_(brief, 'Setting');
  var listCell = planTypeListCell_(lists);

  var range = plan.getRange(V83_FIRST_ROW, V83_FIRST_COL, V83_ROWS, V83_COLS);
  var shownAll = range.getDisplayValues();
  var updated = range.getFormulas().map(function (row, i) {
    return row.map(function (formula, j) {
      var ref = V83_DAY_COLUMNS[j % 10] + (V83_FIRST_ROW + i);
      var plain = 'TRIM(' + ref + ')';
      if (formula.indexOf(plain) === -1 || formula.indexOf('REGEXREPLACE') !== -1) {
        throw new Error('Plan!' + v83Column_(V83_FIRST_COL + j) + (V83_FIRST_ROW + i) + ' is not the expected formula (' +
          describeCell_(formula, shownAll[i][j]) + '). Nothing changed. Run checkAthleteSheetV8_3 for the whole picture.');
      }
      return formula.split(plain).join('TRIM(REGEXREPLACE(' + ref + '&"","(?i)\\s+walk\\s.*$",""))');
    });
  });

  var parents = file.getParents();
  var backup = parents.hasNext()
    ? file.makeCopy(file.getName() + ' (backup before v8.3)', parents.next())
    : file.makeCopy(file.getName() + ' (backup before v8.3)');

  // Plan tab: totals ignore the walk part of a run/walk day
  range.setFormulas(updated);

  // Lists tab: the Plan type column
  lists.getRange(listCell.row, listCell.col).setValue('Plan type').setFontWeight('bold');
  var listRange = lists.getRange(listCell.row + 1, listCell.col, V83_PLAN_TYPES.length, 1);
  listRange.setValues(V83_PLAN_TYPES.map(function (t) { return [t]; }));

  // Brief tab: the Plan type setting under the warm-up setting
  var typeRow = warmRow + 1;
  if (brief.getRange(typeRow, 1, 1, 3).getDisplayValues()[0].join('') !== '') brief.insertRowsAfter(warmRow, 1);
  brief.getRange(typeRow, 1, 1, 3).setValues([['Plan type', '',
    'Run/Walk, Foundation, Development or Performance. Sets the rules the AI follows and the checks on its reply. Required.']]);
  brief.getRange(typeRow, 1).setFontWeight('bold');
  brief.getRange(typeRow, 2).setBackground('#fff9c4').setFontColor('#1d4ed8')
    .setDataValidation(SpreadsheetApp.newDataValidation().requireValueInRange(listRange, true).setAllowInvalid(false).build());
  brief.getRange(typeRow, 3).setFontColor('#6b7280').setWrap(true);
  if (settingsRow) {
    brief.getRange(settingsRow, 1, typeRow - settingsRow + 1, 3)
      .setBorder(true, true, true, true, true, true, '#d1d5db', SpreadsheetApp.BorderStyle.SOLID);
  }

  if (readme && readme.getLastRow() > 0) {
    var values = readme.getRange(1, 1, readme.getLastRow(), 1).getValues();
    values.forEach(function (v, i) {
      var text = String(v[0]);
      if (/Template v8\.[12]\b/.test(text)) readme.getRange(i + 1, 1).setValue(text.replace(/Template v8\.[12]/, 'Template v8.3'));
      if (/^Use a lower case x\./.test(text) && text.indexOf('walk') === -1) {
        readme.getRange(i + 1, 1).setValue(text + ' Run/walk: Easy 5x2min walk 2min means 5 runs of 2 min with a 2 min walk between; the totals count running time only.');
      }
    });
  }

  SpreadsheetApp.flush();
  Logger.log(what + ' patched to v8.3: Plan totals read run/walk days, Lists!' + v83Column_(listCell.col) + listCell.row +
    ' Plan type, Brief "Plan type" in row ' + typeRow + '.');
  Logger.log('Backup: ' + backup.getName() + ' (' + backup.getUrl() + ')');
}

/**
 * Read-only check of the athlete sheet in V83_ATHLETE_SHEET: which of the Plan tab's total formulas
 * (X10:AQ33) are as expected, empty, plain values or something else. Changes nothing.
 */
function checkAthleteSheetV8_3() {
  var text = String(V83_ATHLETE_SHEET || '').trim();
  var match = /\/d\/([a-zA-Z0-9_-]{20,})/.exec(text) || /^([a-zA-Z0-9_-]{20,})$/.exec(text);
  if (!match) throw new Error('Paste the athlete sheet link or ID into V83_ATHLETE_SHEET at the top of this file, Save, then run again.');
  var plan = SpreadsheetApp.openById(match[1]).getSheetByName('Plan');
  if (!plan) throw new Error('That sheet has no Plan tab.');
  var range = plan.getRange(V83_FIRST_ROW, V83_FIRST_COL, V83_ROWS, V83_COLS);
  var formulas = range.getFormulas();
  var shown = range.getDisplayValues();
  var groups = {};
  formulas.forEach(function (row, i) {
    row.forEach(function (formula, j) {
      var ref = V83_DAY_COLUMNS[j % 10] + (V83_FIRST_ROW + i);
      var kind = formula.indexOf('REGEXREPLACE') !== -1 ? 'already v8.3'
        : formula.indexOf('TRIM(' + ref + ')') !== -1 ? 'as expected'
        : describeCell_(formula, shown[i][j]).replace(/: .*/, '');
      (groups[kind] = groups[kind] || []).push(v83Column_(V83_FIRST_COL + j) + (V83_FIRST_ROW + i));
    });
  });
  Object.keys(groups).forEach(function (kind) {
    var cells = groups[kind];
    Logger.log(kind + ': ' + cells.length + ' cell(s), for example ' + cells.slice(0, 6).join(', '));
  });
  Logger.log('X10 formula: ' + (formulas[0][0] ? formulas[0][0].slice(0, 120) : '(none)'));
}

/** "empty", "a value: ...", or "a different formula: ..." for an error message. Never more than 60 characters of content. */
function describeCell_(formula, shown) {
  if (formula) return 'a different formula: ' + formula.slice(0, 60);
  if (String(shown) === '') return 'empty';
  return 'a value, not a formula: ' + String(shown).slice(0, 60);
}

/** 1-based row whose column A is exactly label, or 0. */
function rowWithLabel_(sheet, label) {
  var last = sheet.getLastRow();
  if (last < 1) return 0;
  var values = sheet.getRange(1, 1, last, 1).getDisplayValues();
  for (var r = 0; r < values.length; r++) if (String(values[r][0]).trim() === label) return r + 1;
  return 0;
}

/** The first empty header cell in the Lists header row (the row holding "Session token"). */
function planTypeListCell_(lists) {
  var values = lists.getDataRange().getDisplayValues();
  for (var r = 0; r < values.length; r++) {
    if (values[r].indexOf('Session token') === -1) continue;
    if (values[r].indexOf('Plan type') !== -1) throw new Error('The Lists tab already has a Plan type column. Nothing changed.');
    var c = values[r].length;
    while (c > 0 && String(values[r][c - 1]).trim() === '') c--;
    return { row: r + 1, col: c + 1 };
  }
  throw new Error('The Lists tab has no "Session token" header. Nothing changed.');
}

function v83Column_(n) {
  var s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

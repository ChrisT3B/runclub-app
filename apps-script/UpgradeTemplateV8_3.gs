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
 *    Repair: if weeks were cut and pasted out of place on the Plan tab, run the template upgrade first, then
 *    `repairAthleteSheetV8_3`. It moves shifted weeks back, rewrites the Plan and Athlete view week formulas
 *    from the template, and applies the rest of v8.3. Your sessions, phases, notes and Locked are kept.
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

/**
 * Repair and upgrade the athlete sheet in V83_ATHLETE_SHEET from the (already v8.3) template:
 * weeks moved two columns left by a cut and paste are moved back, every formula in the Plan tab's
 * week rows (10 to 33) and the Athlete view's week rows (15 to 38) is rewritten from the template,
 * then the Lists, Brief and ReadMe parts of v8.3 are applied. Typed entries are never cleared.
 */
function repairAthleteSheetV8_3() {
  var text = String(V83_ATHLETE_SHEET || '').trim();
  var match = /\/d\/([a-zA-Z0-9_-]{20,})/.exec(text) || /^([a-zA-Z0-9_-]{20,})$/.exec(text);
  if (!match) throw new Error('Paste the athlete sheet link or ID into V83_ATHLETE_SHEET at the top of this file, Save, then run again.');
  var templateId = PropertiesService.getScriptProperties().getProperty('TEMPLATE_ID');
  if (!templateId) throw new Error('No TEMPLATE_ID Script Property. Run this in the Plan Intake project.');
  var template = SpreadsheetApp.openById(templateId);
  var tBrief = template.getSheetByName('Brief');
  if (!tBrief || !rowWithLabel_(tBrief, 'Plan type')) throw new Error('Run upgradeTemplateToV8_3 on the template first. Nothing changed.');
  upgradeV83_(match[1], 'Athlete sheet', template);
}

function upgradeV83_(id, what, template) {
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

  var repair = template ? repairPlan_(ss, template, warmRow) : null;

  var range = plan.getRange(V83_FIRST_ROW, V83_FIRST_COL, V83_ROWS, V83_COLS);
  var shownAll = range.getDisplayValues();
  var updated = repair ? null : range.getFormulas().map(function (row, i) {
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

  // Plan tab: totals ignore the walk part of a run/walk day (a repair takes the template's formulas instead)
  if (repair) repair.apply();
  else range.setFormulas(updated);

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
  if (repair) Logger.log(repair.summary());
  Logger.log('Backup: ' + backup.getName() + ' (' + backup.getUrl() + ')');
}

/**
 * Checks a damaged athlete sheet against the template and returns { apply, summary }. Nothing is
 * changed until apply() runs. Brief references in the copied formulas are moved to the athlete sheet's
 * row with the same label (an older sheet can sit a row higher). Refuses if a referenced Brief row has no
 * match, if the Paces layout or the Plan headings differ, or if a formula refers to the Athlete tab.
 */
function repairPlan_(ss, template, warmRow) {
  var plan = ss.getSheetByName('Plan');
  var view = ss.getSheetByName('Athlete view');
  var tPlan = template.getSheetByName('Plan');
  var tView = template.getSheetByName('Athlete view');
  if (!view || !tPlan || !tView) throw new Error('The athlete sheet or the template is missing a Plan or Athlete view tab. Nothing changed.');

  var briefRows = labelRowMap_(template.getSheetByName('Brief'), ss.getSheetByName('Brief'));
  var tPaces = template.getSheetByName('Paces');
  if (tPaces) sameLabels_(ss.getSheetByName('Paces'), tPaces, tPaces.getLastRow(), 'Paces');
  var heads = plan.getRange(9, 1, 1, 23).getDisplayValues()[0].join('|');
  if (heads !== tPlan.getRange(9, 1, 1, 23).getDisplayValues()[0].join('|')) {
    throw new Error('The Plan tab headings (row 9) differ from the template. Nothing changed.');
  }

  // Weeks moved two columns left: column A holds a phase and column C does not
  var phases = listColumn_(ss.getSheetByName('Lists'), 'Phase');
  var block = plan.getRange(V83_FIRST_ROW, 1, V83_ROWS, 11).getValues();
  var shifted = [];
  block.forEach(function (row, i) {
    if (phases.indexOf(String(row[0]).trim()) !== -1 && phases.indexOf(String(row[2]).trim()) === -1) shifted.push(i);
  });
  // Prepare every formula now, so a reference that cannot be moved stops the repair before anything changes
  var planRows = prepareRows_(tPlan, V83_FIRST_ROW, V83_ROWS, briefRows, true);
  var viewRows = prepareRows_(tView, 15, 24, briefRows, false);
  var moved = briefRows.moved;

  return {
    apply: function () {
      shifted.forEach(function (i) {
        // A:I held phase, microcycle days and Day 1 to Day 7; they belong in C:K
        plan.getRange(V83_FIRST_ROW + i, 3, 1, 9).setValues([block[i].slice(0, 9)]);
      });
      writeRows_(plan, planRows);
      writeRows_(view, viewRows);
    },
    summary: function () {
      return 'Repair: ' + (shifted.length ? 'moved back weeks ' + shifted.map(function (i) { return i + 1; }).join(', ') : 'no shifted weeks') +
        '; ' + planRows.count + ' Plan and ' + viewRows.count + ' Athlete view formulas rewritten from the template' +
        (moved.length ? '; Brief references moved to this sheet\'s rows (' + moved.join(', ') + ')' : '') + '.';
    }
  };
}

/**
 * Template Brief row number -> athlete Brief row number, matched on the column A label. map(row) throws
 * if a labelled template row has no match; rows without a label keep their number only if the layouts
 * agree up to that row.
 */
function labelRowMap_(tBrief, brief) {
  if (!tBrief || !brief) throw new Error('The Brief tab is missing. Nothing changed.');
  var t = tBrief.getRange(1, 1, tBrief.getLastRow(), 1).getDisplayValues().map(function (r) { return String(r[0]).trim(); });
  var a = brief.getRange(1, 1, brief.getLastRow(), 1).getDisplayValues().map(function (r) { return String(r[0]).trim(); });
  var moved = [];
  var map = function (row) {
    var label = t[row - 1];
    var target = label ? a.indexOf(label) + 1 : (t.slice(0, row).join('|') === a.slice(0, row).join('|') ? row : 0);
    if (!target) {
      throw new Error('A Plan formula reads Brief row ' + row + (label ? ' ("' + label + '")' : '') +
        ', which this sheet\'s Brief does not have. Nothing changed.');
    }
    if (target !== row) {
      var note = (label || 'row ' + row) + ' ' + row + '->' + target;
      if (moved.indexOf(note) === -1) moved.push(note);
    }
    return target;
  };
  map.moved = moved;
  return map;
}

/** A template formula with its Brief references moved to the athlete sheet's rows. */
function moveBriefRefs_(formula, briefRows) {
  if (/(^|[^A-Za-z_ ])'?Athlete'?!/.test(formula)) {
    throw new Error('A template formula refers to the Athlete tab, which this repair does not handle. Nothing changed.');
  }
  return formula.replace(/(Brief!)(\$?[A-Z]{1,3}\$?)(\d+)(?::(\$?[A-Z]{1,3}\$?)(\d+))?/g, function (all, sheet, c1, r1, c2, r2) {
    return sheet + c1 + briefRows(Number(r1)) + (c2 ? ':' + c2 + briefRows(Number(r2)) : '');
  });
}

/**
 * The template's formula cells in a block of rows, as runs of neighbouring cells, with Brief references
 * moved. Plan column A (week numbers) takes the template's value where it is not a formula.
 */
function prepareRows_(from, firstRow, rows, briefRows, weekNumbers) {
  var width = from.getLastColumn();
  var src = from.getRange(firstRow, 1, rows, width);
  var formulas = src.getFormulas();
  var values = src.getValues();
  var runs = [];
  var count = 0;
  formulas.forEach(function (row, i) {
    var r = firstRow + i;
    if (weekNumbers && !row[0]) runs.push({ row: r, col: 1, value: values[i][0] });
    var j = 0;
    while (j < width) {
      if (!row[j]) { j++; continue; }
      var start = j;
      while (j < width && row[j]) j++;
      runs.push({ row: r, col: start + 1, formulas: row.slice(start, j).map(function (f) { return moveBriefRefs_(f, briefRows); }) });
      count += j - start;
    }
  });
  runs.count = count;
  return runs;
}

function writeRows_(sheet, runs) {
  runs.forEach(function (run) {
    if (run.formulas) sheet.getRange(run.row, run.col, 1, run.formulas.length).setFormulas([run.formulas]);
    else sheet.getRange(run.row, run.col).setValue(run.value);
  });
}

/** Column A text of the two sheets must match from row 1 to lastRow. */
function sameLabels_(sheet, tSheet, lastRow, name) {
  if (!sheet || !tSheet) throw new Error('The ' + name + ' tab is missing. Nothing changed.');
  var a = sheet.getRange(1, 1, lastRow, 1).getDisplayValues().join('|');
  var b = tSheet.getRange(1, 1, lastRow, 1).getDisplayValues().join('|');
  if (a !== b) throw new Error('The ' + name + ' tab layout differs from the template, so its formulas cannot be copied safely. Nothing changed.');
}

/** The values under a Lists header. */
function listColumn_(lists, header) {
  var values = lists.getDataRange().getDisplayValues();
  for (var r = 0; r < values.length; r++) {
    var c = values[r].indexOf(header);
    if (c === -1) continue;
    var out = [];
    for (var i = r + 1; i < values.length && String(values[i][c]).trim() !== ''; i++) out.push(String(values[i][c]).trim());
    return out;
  }
  throw new Error('The Lists tab has no "' + header + '" column. Nothing changed.');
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

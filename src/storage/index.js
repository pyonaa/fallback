// Saves and reads all of Fallback's records in Forge's Key-Value Store:
// each record is a value saved under a unique name, called its key.
// Backend only: screens can't use this file directly.
// The keys and records are described in docs/ARCHITECTURE.md, section 2.

import { kvs, WhereConditions } from '@forge/kvs';

// ----- Keys -----
// Every key is built here, so the format lives in one place.
// Leaving out the last ID gives the start of a key, which the list functions use:
// procedureKey('icu', 'pharmacy') is "proc:icu:pharmacy", and procedureKey('icu') is "proc:icu".

const joinKey = (...parts) => parts.join(':');

const systemKey = (...ids) => joinKey('sys', ...ids); // sys:<systemId>
const departmentKey = (...ids) => joinKey('dept', ...ids); // dept:<departmentId>
const procedureKey = (...ids) => joinKey('proc', ...ids); // proc:<departmentId>:<systemId>
const mappingKey = (...ids) => joinKey('map', ...ids); // map:<systemId>:<departmentId>
const settingsKey = () => 'settings';
const phoneTreeKey = () => 'phonetree';
const activationKey = (...ids) => joinKey('act', ...ids); // act:<activationId>
const acknowledgementKey = (...ids) => joinKey('ack', ...ids); // ack:<activationId>:<departmentId>
const recoveryTaskKey = (...ids) => joinKey('rec', ...ids); // rec:<activationId>:<departmentId>
const findingKey = (...ids) => joinKey('find', ...ids); // find:<activationId>:<n>
const reviewKey = (...ids) => joinKey('review', ...ids); // review:<activationId>

// Returns every saved value whose key starts with keyStart, as a plain array.
// The ":" added at the end makes "ack:INC-12:" match only INC-12, not INC-120.
// A list can be a moment out of date. A get is always current.
const listValues = async (keyStart) => {
  const values = [];
  let cursor; // marks where the next page starts
  do {
    // 20 per page, because the Forge docs disagree on the maximum (20 or 100)
    let query = kvs.query().where('key', WhereConditions.beginsWith(`${keyStart}:`)).limit(20);
    if (cursor) query = query.cursor(cursor);
    const page = await query.getMany();
    values.push(...page.results.map((result) => result.value));
    cursor = page.nextCursor;
  } while (cursor);
  return values;
};

// ----- Systems: { id, ... } -----

export const saveSystem = (system) => kvs.set(systemKey(system.id), system);
export const getSystem = (systemId) => kvs.get(systemKey(systemId));
export const listSystems = () => listValues(systemKey());

// ----- Departments: { id, ... } -----

export const saveDepartment = (department) => kvs.set(departmentKey(department.id), department);
export const getDepartment = (departmentId) => kvs.get(departmentKey(departmentId));
export const listDepartments = () => listValues(departmentKey());

// ----- Procedures: { departmentId, systemId, ... } -----

export const saveProcedure = (procedure) =>
  kvs.set(procedureKey(procedure.departmentId, procedure.systemId), procedure);
export const getProcedure = (departmentId, systemId) => kvs.get(procedureKey(departmentId, systemId));
// Lists one department's procedures, or all of them if no department is given
export const listProcedures = (departmentId) =>
  listValues(departmentId ? procedureKey(departmentId) : procedureKey());

// ----- Mappings: { systemId, departmentId, ... } -----

export const saveMapping = (mapping) =>
  kvs.set(mappingKey(mapping.systemId, mapping.departmentId), mapping);
export const getMapping = (systemId, departmentId) => kvs.get(mappingKey(systemId, departmentId));
// Lists one system's mappings, or all of them if no system is given
export const listMappings = (systemId) =>
  listValues(systemId ? mappingKey(systemId) : mappingKey());

// ----- Settings and phone tree: one record each -----

export const saveSettings = (settings) => kvs.set(settingsKey(), settings);
export const getSettings = () => kvs.get(settingsKey());

export const savePhoneTree = (phoneTree) => kvs.set(phoneTreeKey(), phoneTree);
export const getPhoneTree = () => kvs.get(phoneTreeKey());

// ----- Activations: { id, ... } -----

export const saveActivation = (activation) => kvs.set(activationKey(activation.id), activation);
export const getActivation = (activationId) => kvs.get(activationKey(activationId));
export const listActivations = () => listValues(activationKey());

// Saves a value only if its key isn't used yet, so nothing saved earlier is overwritten.
// Returns true if it was saved, or false if the key already exists.
const saveIfNew = async (key, value) => {
  try {
    await kvs.set(key, value, { keyPolicy: 'FAIL_IF_EXISTS' });
    return true;
  } catch (error) {
    // Forge gives the error code KEY_CONFLICT when the key already exists.
    // Checked on a real site on 2026-12-11 (task #22).
    if (error.code === 'KEY_CONFLICT') return false;
    throw error; // any other problem is a real failure, so don't hide it
  }
};

// Saves a new activation only if its ID isn't used yet, so the same incident can't start two.
// Returns true if it was saved, or false if that activation already exists.
export const createActivation = (activation) => saveIfNew(activationKey(activation.id), activation);

export const deleteActivation = (activationId) => kvs.delete(activationKey(activationId));

// Saves changes to an activation, but only if its status is still expectedStatus.
// Returns true only for the call that changed it, so if the 5-minute check and a cancel
// (or two checks) act at the same moment, exactly one of them wins.
// Works like markOverdue: it saves and gets back the record it replaced.
export const updateActivationIfStatus = async (activation, expectedStatus, changes) => {
  const key = activationKey(activation.id);
  // PREVIOUS makes Forge give back the value that this save replaced
  const replaced = await kvs.set(
    key,
    { ...activation, ...changes },
    { keyPolicy: 'OVERRIDE', returnValue: 'PREVIOUS' }
  );
  const previous = replaced?.value;
  if (previous?.status === expectedStatus) return true;

  // Someone else changed it first, so put their record back.
  // If the record had been deleted in the meantime (cancelled), delete ours too.
  if (previous) await kvs.set(key, previous);
  else await kvs.delete(key);
  return false;
};

// ----- Acknowledgements: { activationId, departmentId, ... } -----

export const saveAcknowledgement = (acknowledgement) =>
  kvs.set(
    acknowledgementKey(acknowledgement.activationId, acknowledgement.departmentId),
    acknowledgement
  );
// Saves a new "waiting" acknowledgement, but never replaces one that is already there.
// Returns true if it was saved, or false if that department already has one.
export const createAcknowledgement = (acknowledgement) =>
  saveIfNew(
    acknowledgementKey(acknowledgement.activationId, acknowledgement.departmentId),
    acknowledgement
  );
export const getAcknowledgement = (activationId, departmentId) =>
  kvs.get(acknowledgementKey(activationId, departmentId));
export const listAcknowledgements = (activationId) => listValues(acknowledgementKey(activationId));
export const deleteAcknowledgement = (activationId, departmentId) =>
  kvs.delete(acknowledgementKey(activationId, departmentId));

// Marks a waiting department as overdue. escalatedAt is the time it was marked.
// Returns true only for the call that changed it from "waiting", so if the 5-minute check
// runs twice at the same moment, only one run gets true and notifies people.
export const markOverdue = async (acknowledgement, escalatedAt) => {
  const key = acknowledgementKey(acknowledgement.activationId, acknowledgement.departmentId);
  // PREVIOUS makes Forge give back the value that this save replaced
  const replaced = await kvs.set(
    key,
    { ...acknowledgement, status: 'overdue', escalatedAt },
    { keyPolicy: 'OVERRIDE', returnValue: 'PREVIOUS' }
  );
  const previous = replaced?.value;
  if (previous?.status === 'waiting') return true;

  // Someone acknowledged at the very same moment, so put their record back
  if (previous && previous.status !== 'overdue') await kvs.set(key, previous);
  return false;
};

// Acknowledges a waiting or overdue department. Only the first acknowledgement counts.
// current is the record as just read with getAcknowledgement.
// fields: { acknowledgedAt, acknowledgedBy, acknowledgedHow, recordedByAccountId }
// Returns { saved: true }, or { saved: false, previous } when it can't be acknowledged any more
// (previous is the record found: someone else acknowledged first, or it was stood down).
// Like markOverdue, it saves and gets back the record it replaced, so if two people press
// at the same moment, exactly one of them gets saved: true.
export const acknowledgeDepartment = async (current, fields) => {
  const key = acknowledgementKey(current.activationId, current.departmentId);
  // PREVIOUS makes Forge give back the value that this save replaced
  const replaced = await kvs.set(
    key,
    { ...current, ...fields, status: 'acknowledged' },
    { keyPolicy: 'OVERRIDE', returnValue: 'PREVIOUS' }
  );
  const previous = replaced?.value;

  if (!previous || !['waiting', 'overdue'].includes(previous.status)) {
    // Someone acknowledged first, or the department was stood down, so put their record back.
    // If the record had been deleted in the meantime, delete ours too.
    if (previous) await kvs.set(key, previous);
    else await kvs.delete(key);
    return { saved: false, previous };
  }

  // The 5-minute check marked it overdue after it was read, so keep its "escalated at" time
  if (previous.escalatedAt !== current.escalatedAt) {
    await kvs.set(key, { ...previous, ...fields, status: 'acknowledged' });
  }
  return { saved: true };
};

// True when someone acknowledged the department, or the 5-minute check marked it overdue,
// between reading the record (current) and saving over it (previous is what was replaced)
const changedSince = (current, previous) =>
  previous.status !== current.status ||
  previous.acknowledgedAt !== current.acknowledgedAt ||
  previous.escalatedAt !== current.escalatedAt;

// Stands down a waiting, overdue or acknowledged department (task #26): it no longer needs paper,
// so escalation and recovery leave it out. current is the record as just read with getAcknowledgement.
// fields: { stoodDownAt, stoodDownByAccountId }. Every other field is kept, so Activate again can restore it.
// Returns { saved: true }, or { saved: false, previous } when it was already stood down or is gone.
// Like acknowledgeDepartment, it saves and gets back the record it replaced, so an acknowledgement
// or overdue mark saved at the same moment is never lost.
export const standDownDepartment = async (current, fields) => {
  const key = acknowledgementKey(current.activationId, current.departmentId);
  // PREVIOUS makes Forge give back the value that this save replaced
  const replaced = await kvs.set(
    key,
    { ...current, ...fields, status: 'stood down' },
    { keyPolicy: 'OVERRIDE', returnValue: 'PREVIOUS' }
  );
  const previous = replaced?.value;

  if (!previous || previous.status === 'stood down') {
    // Someone stood it down first, so put their record back (with their time and name).
    // If the record had been deleted in the meantime, delete ours too.
    if (previous) await kvs.set(key, previous);
    else await kvs.delete(key);
    return { saved: false, previous };
  }

  // It was acknowledged or marked overdue after it was read, so keep that too
  if (changedSince(current, previous)) await kvs.set(key, { ...previous, ...fields, status: 'stood down' });
  return { saved: true };
};

// What a stood-down department goes back to: "acknowledged" if it had acknowledged,
// else "overdue" if the 5-minute check had marked it, else "waiting". The stand-down fields are removed.
const restoreFromStandDown = (record) => {
  const restored = { ...record };
  delete restored.stoodDownAt;
  delete restored.stoodDownByAccountId;
  restored.status = 'waiting';
  if (record.escalatedAt) restored.status = 'overdue';
  if (record.acknowledgedAt) restored.status = 'acknowledged';
  return restored;
};

// Brings a stood-down department back into the downtime (Activate again, task #26).
// current is the record as just read with getAcknowledgement.
// Returns { saved: true, previous }, or { saved: false, previous } when it was no longer stood down
// (someone activated it again first) or is gone. previous is the stood-down record that was replaced,
// so the caller can put it back.
// Like acknowledgeDepartment, it saves and gets back the record it replaced, so two presses
// at the same moment can't undo each other.
export const activateDepartmentAgain = async (current) => {
  const key = acknowledgementKey(current.activationId, current.departmentId);
  // PREVIOUS makes Forge give back the value that this save replaced
  const replaced = await kvs.set(key, restoreFromStandDown(current), {
    keyPolicy: 'OVERRIDE',
    returnValue: 'PREVIOUS',
  });
  const previous = replaced?.value;

  if (previous?.status !== 'stood down') {
    // Someone activated it again first, so put their record back.
    // If the record had been deleted in the meantime, delete ours too.
    if (previous) await kvs.set(key, previous);
    else await kvs.delete(key);
    return { saved: false, previous };
  }

  // It was activated again, acknowledged and stood down again after it was read, so restore from that
  if (changedSince(current, previous)) await kvs.set(key, restoreFromStandDown(previous));
  return { saved: true, previous };
};

// ----- Recovery tasks: { activationId, departmentId, ... } -----

export const saveRecoveryTask = (recoveryTask) =>
  kvs.set(recoveryTaskKey(recoveryTask.activationId, recoveryTask.departmentId), recoveryTask);
// Saves a new recovery task, but never replaces one that is already there (task #31),
// so a second "resolved" event can't wipe out counts already logged.
// Returns true if it was saved, or false if that department already has one.
export const createRecoveryTask = (recoveryTask) =>
  saveIfNew(recoveryTaskKey(recoveryTask.activationId, recoveryTask.departmentId), recoveryTask);
export const getRecoveryTask = (activationId, departmentId) =>
  kvs.get(recoveryTaskKey(activationId, departmentId));
export const listRecoveryTasks = (activationId) => listValues(recoveryTaskKey(activationId));

// ----- Findings: { activationId, n, ... }, where n is the finding's number (1, 2, 3...) -----

export const saveFinding = (finding) =>
  kvs.set(findingKey(finding.activationId, finding.n), finding);
export const getFinding = (activationId, n) => kvs.get(findingKey(activationId, n));
export const listFindings = (activationId) => listValues(findingKey(activationId));

// ----- After-action reviews: { activationId, jiraTaskKey, createdAt, lockedUntil } (task #54) -----

export const getReview = (activationId) => kvs.get(reviewKey(activationId));
export const saveReview = (review) => kvs.set(reviewKey(review.activationId), review);

// Saves review (with a new lockedUntil time), but only if the saved record is still exactly current,
// the record as just read with getReview (undefined if there was none yet).
// Returns true only for the call that locked it, so if two admins press the button at the same moment,
// only one of them creates Jira tasks. Works like markOverdue: it saves and gets back the record it replaced.
export const lockReview = async (current, review) => {
  const key = reviewKey(review.activationId);
  // PREVIOUS makes Forge give back the value that this save replaced
  const replaced = await kvs.set(key, review, { keyPolicy: 'OVERRIDE', returnValue: 'PREVIOUS' });
  const previous = replaced?.value;
  // Both records are built by the same code, so their fields are always in the same order
  if (JSON.stringify(previous) === JSON.stringify(current)) return true;

  // Someone else changed it first, so put their record back
  if (previous) await kvs.set(key, previous);
  else await kvs.delete(key);
  return false;
};

// ----- All records -----

// Tells whether anything at all is saved. A query without "where" looks at every record.
// Like a list, this can be a moment out of date.
export const hasAnyRecords = async () => (await kvs.query().getOne()) !== undefined;

// Deletes everything Fallback has saved and returns how many records were deleted.
// It finds every key first and only then deletes, because deleting
// while still going through the pages could make it skip some records.
// If a delete fails, it stops with an error. Running it again deletes what is left.
export const deleteAllRecords = async () => {
  const keys = [];
  let cursor; // marks where the next page starts
  do {
    let query = kvs.query().limit(20);
    if (cursor) query = query.cursor(cursor);
    const page = await query.getMany();
    keys.push(...page.results.map((result) => result.key));
    cursor = page.nextCursor;
  } while (cursor);

  for (const key of keys) {
    await kvs.delete(key);
  }
  return keys.length;
};

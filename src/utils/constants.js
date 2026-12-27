export { OPERATION_CODES, STREET_TIME_CODES, OFFICE_TIME_CODES, LEAVE_CODES } from './uspsConstants';

export const DAY_TYPES = {
  NORMAL: 'normal',
  MONDAY: 'monday',
  SATURDAY: 'saturday',
  DAY_AFTER_HOLIDAY: 'day-after-holiday',
};

export const DEFAULT_ROUTE_CONFIG = {
  startTime: '07:30',
  tourLength: 8.5,
  lunchDuration: 30,
  comfortStopDuration: 10,
};

export const TIME_CONSTANTS = {
  FIXED_OFFICE_TIME: 33,
  FLATS_PER_FOOT: 115,
  LETTERS_PER_FOOT: 227,
  FLATS_CASE_RATE: 8,
  LETTERS_CASE_RATE: 18,
  // Twin of USPS_STANDARDS.LOAD_TRUCK_TIME (uspsConstants.js); keep the
  // two in step. 0.2 since the Dec 27, 2026 prediction study.
  LOAD_TRUCK_TIME: 0.2,
};

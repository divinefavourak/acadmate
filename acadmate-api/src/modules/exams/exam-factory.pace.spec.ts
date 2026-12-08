import { pacedMinutes } from './exam-factory.service';

describe('pacedMinutes', () => {
  it('runs at the Mock pace of 45 seconds a question', () => {
    expect(pacedMinutes(20)).toBe(15);
    expect(pacedMinutes(40)).toBe(30);
    expect(pacedMinutes(60)).toBe(45);
  });

  it('rounds up to whole minutes', () => {
    expect(pacedMinutes(15)).toBe(12); // 11.25 minutes
  });

  it('never gives less than 5 minutes', () => {
    expect(pacedMinutes(1)).toBe(5);
  });
});

import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { CreateShareRequestDto } from '../../src/modules/share/share.dto';

describe('Share request validation', () => {
  it('accepts an explicit seven-day share', async () => {
    const input = plainToInstance(CreateShareRequestDto, { permission: 'READ', allowExport: false, expiresInDays: 7 });
    expect(await validate(input)).toHaveLength(0);
  });

  it('rejects invalid duration, permission and export flags', async () => {
    const input = plainToInstance(CreateShareRequestDto, { permission: 'EDIT', allowExport: 'false', expiresInDays: -1 });
    const errors = await validate(input);
    expect(errors.map((error) => error.property)).toEqual(expect.arrayContaining(['permission', 'allowExport', 'expiresInDays']));
  });
});

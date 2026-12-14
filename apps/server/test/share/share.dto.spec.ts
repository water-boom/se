import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { CreateShareRequestDto } from '../../src/modules/share/share.dto';

describe('Share request validation', () => {
  it('accepts an explicit seven-day share with includeChildren', async () => {
    const input = plainToInstance(CreateShareRequestDto, {
      permission: 'READ',
      allowExport: false,
      includeChildren: true,
      expiresInDays: 7,
    });
    expect(await validate(input)).toHaveLength(0);
  });

  it('rejects invalid duration, permission, includeChildren and export flags', async () => {
    const input = plainToInstance(CreateShareRequestDto, {
      permission: 'EDIT',
      allowExport: 'false',
      includeChildren: 'yes',
      expiresInDays: -1,
    });
    const errors = await validate(input);
    expect(errors.map((error) => error.property)).toEqual(
      expect.arrayContaining(['permission', 'allowExport', 'includeChildren', 'expiresInDays']),
    );
  });
});

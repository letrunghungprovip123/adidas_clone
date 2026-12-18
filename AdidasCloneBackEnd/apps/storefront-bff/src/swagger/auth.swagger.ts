import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class RegisterSwaggerDto {
  @ApiProperty({ example: 'member.demo@nike.local', description: 'Unique email address' })
  email!: string;

  @ApiProperty({ example: 'NikeStrongPass!2026', minLength: 12, description: 'Password (12–128 characters)' })
  password!: string;
}

export class LoginSwaggerDto {
  @ApiProperty({ example: 'admin@adidas-clone.local', description: 'Registered account email' })
  email!: string;

  @ApiProperty({ example: 'AdminPass@123456', description: 'Account password' })
  password!: string;
}

export class SocialLoginSwaggerDto {
  @ApiProperty({ example: 'eyJhbGciOiJSUzI1NiIsImtpZCI6Ii4uLiJ9...', description: 'Firebase ID Token verified against Google JWKS' })
  idToken!: string;
}

export class RefreshTokenSwaggerDto {
  @ApiProperty({ example: 'rft_0192837465abcdef...', description: 'Valid refresh token issued during login' })
  refresh_token!: string;
}

export class LogoutSwaggerDto {
  @ApiPropertyOptional({ example: 'rft_0192837465abcdef...', description: 'Refresh token to revoke' })
  refresh_token?: string;
}

export class PasswordResetRequestSwaggerDto {
  @ApiProperty({ example: 'member.demo@nike.local', description: 'Registered account email to receive reset token' })
  email!: string;
}

export class PasswordResetConfirmSwaggerDto {
  @ApiProperty({ example: 'rst_token_1234567890abcdef', description: 'Password reset token from email' })
  token!: string;

  @ApiProperty({ example: 'NewStrongPass!2026', minLength: 12, description: 'New password (12–128 characters)' })
  new_password!: string;
}

export class EmailVerifyRequestSwaggerDto {
  @ApiProperty({ example: 'member.demo@nike.local', description: 'Account email to verify' })
  email!: string;
}

export class EmailVerifyConfirmSwaggerDto {
  @ApiProperty({ example: '123456', description: 'Verification token or OTP code' })
  token!: string;
}

export class ChangePasswordSwaggerDto {
  @ApiProperty({ example: 'CurrentStrongPass!2026', description: 'Current account password' })
  old_password!: string;

  @ApiProperty({ example: 'UpdatedStrongPass!2026', minLength: 12, description: 'New account password (12–128 characters)' })
  new_password!: string;
}

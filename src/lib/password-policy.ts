export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export const PASSWORD_MIN_LENGTH_MESSAGE = `密码至少需要 ${PASSWORD_MIN_LENGTH} 个字符`;
export const PASSWORD_MAX_LENGTH_MESSAGE = `密码不能超过 ${PASSWORD_MAX_LENGTH} 个字符`;
export const PASSWORD_WHITESPACE_MESSAGE = "密码不能只包含空白字符";

export function stripAccidentalBoundaryNewlines(value: string): string {
  return value.replace(/^[\r\n]+|[\r\n]+$/g, "");
}

export function getCredentialPasswordValidationMessage(
  value: string,
): string | null {
  const password = stripAccidentalBoundaryNewlines(value);
  const length = Array.from(password).length;

  if (length === 0) {
    return "密码不能为空";
  }

  if (length > PASSWORD_MAX_LENGTH) {
    return PASSWORD_MAX_LENGTH_MESSAGE;
  }

  if (password.trim().length === 0) {
    return PASSWORD_WHITESPACE_MESSAGE;
  }

  return null;
}

export function getNewPasswordValidationMessage(value: string): string | null {
  const password = stripAccidentalBoundaryNewlines(value);
  const length = Array.from(password).length;

  if (length < PASSWORD_MIN_LENGTH) {
    return PASSWORD_MIN_LENGTH_MESSAGE;
  }

  if (length > PASSWORD_MAX_LENGTH) {
    return PASSWORD_MAX_LENGTH_MESSAGE;
  }

  if (password.trim().length === 0) {
    return PASSWORD_WHITESPACE_MESSAGE;
  }

  return null;
}

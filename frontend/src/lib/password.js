// The messages for a new password and its confirmation. On edit both may stay empty.
export function passwordProblems({ password, confirmPassword }, required) {
  if (!password && !confirmPassword && !required) return {};
  const problems = {};
  if (!password) problems.password = 'Password is required.';
  else if (password.length < 10) problems.password = 'Use at least 10 characters.';
  if (!confirmPassword) problems.confirmPassword = 'Confirm the password.';
  else if (password !== confirmPassword) problems.confirmPassword = 'The two passwords do not match.';
  return problems;
}

export class LoginService {
  authenticate(email: string): boolean {
    return email.length > 0
  }
}

export function createLoginService(): LoginService {
  return new LoginService()
}

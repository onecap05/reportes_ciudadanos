export class ApiError extends Error {
  constructor(public status: number, message: string, public reason?: string, public fields: string[] = []) { super(message) }
}

export class ApiConnectionError extends Error {}

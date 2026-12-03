// Error de reglas del dominio (validaciones). Se lanza SIEMPRE antes de modificar el estado.
export class DomainError extends Error {
  constructor(message, code = 'DOMAIN', details = null) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }
}

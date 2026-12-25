import { ConnectionResult, DatabaseConfig } from './interface'
import { MySQLManager } from './mysql'

/** MariaDB speaks the MySQL protocol, so only the naming differs. */
export class MariaDBManager extends MySQLManager {
  async connect(config: DatabaseConfig, connectionId: string): Promise<ConnectionResult> {
    const result = await super.connect(config, connectionId)
    if (result.success && config.readonly) {
      this.readonlyConnections.add(connectionId)
    }
    return { ...result, message: result.message.replace('MySQL', 'MariaDB') }
  }

  getConnectionInfo(
    connectionId: string
  ): { host: string; port: number; database: string; type: string } | null {
    const info = super.getConnectionInfo(connectionId)
    return info && { ...info, type: 'mariadb' }
  }
}

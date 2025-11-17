// Tambahkan di atas komponen App
interface EmployeeData {
  employeeId: string;
  descriptor: number[];
  timestamp: string;
}

export class ApiService {
  private static BASE_URL = "http://localhost:3001/api"; // Ganti dengan URL backend Anda

  static async registerEmployee(data: EmployeeData) {
    try {
      const response = await fetch(`${this.BASE_URL}/employees/register`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      return await response.json();
    } catch (error) {
      console.error("Error registering employee:", error);
      throw error;
    }
  }

  static async checkAttendance(descriptor: number[]) {
    try {
      const response = await fetch(`${this.BASE_URL}/attendance/check`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ descriptor }),
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      return await response.json();
    } catch (error) {
      console.error("Error checking attendance:", error);
      throw error;
    }
  }

  static async getAllEmployees() {
    try {
      const response = await fetch(`${this.BASE_URL}/employees`);

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      return await response.json();
    } catch (error) {
      console.error("Error fetching employees:", error);
      throw error;
    }
  }
}

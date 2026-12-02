
import { Rider, User, UserRole, Client, DeliveryOrder } from './types';

export const ADMIN_CREDENTIALS = {
  email: 'shivunxg@gmail.com',
  password: 'Rishi@270720'
};

export const MOCK_ADMIN: User = {
  id: 'admin-1',
  name: 'System Admin',
  role: UserRole.ADMIN,
  email: ADMIN_CREDENTIALS.email,
  password: ADMIN_CREDENTIALS.password
};

export const INITIAL_USERS: User[] = [];

export const INITIAL_CLIENTS: Client[] = [];

export const INITIAL_RIDERS: Rider[] = [];
export const INITIAL_RECRUITERS: User[] = INITIAL_USERS;

export const INITIAL_DELIVERY_ORDERS: DeliveryOrder[] = [];

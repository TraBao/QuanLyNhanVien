import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http'; 
import { BehaviorSubject, Observable } from 'rxjs';
import { MatSnackBar } from '@angular/material/snack-bar';
import * as signalR from '@microsoft/signalr';
import { UserService } from './user.service';
export interface Notification {
  id: number;
  userId: string;
  type: string;
  message: string;
  link: string | null;
  createdAt: string;
  isRead: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class NotificationService {
  private hubConnection!: signalR.HubConnection;
  private apiUrl = 'http://localhost:8080/api/notifications';

  private notificationsSubject = new BehaviorSubject<Notification[]>([]);
  public notifications$ = this.notificationsSubject.asObservable();

  private unreadCountSubject = new BehaviorSubject<number>(0);
  public unreadCount$ = this.unreadCountSubject.asObservable();

  constructor(
    private http: HttpClient,
    private snackBar: MatSnackBar,
    private userService: UserService
  ) {
    this.userService.currentUser$.subscribe(user => {
      if (user && user.token) {
        this.startConnection(user.token);
      } else {
        this.stopConnection();
      }
    });
  }
  private startConnection(token: string): void {
    if (this.hubConnection?.state === signalR.HubConnectionState.Connected) {
      return;
    }

    this.hubConnection = new signalR.HubConnectionBuilder()
      .withUrl('http://localhost:8080/notificationhub', {
        accessTokenFactory: () => token
      })
      .withAutomaticReconnect()
      .build();

    this.hubConnection
      .start()
      .then(() => {
        console.log('NotificationHub connection started successfully!');
        this.addReceiveNotificationListener();
        this.loadInitialNotifications(); // Tải dữ liệu cũ sau khi kết nối
      })
      .catch(err => console.error('Error while starting NotificationHub connection: ' + err));
  }

  private stopConnection(): void {
    if (this.hubConnection) {
      this.hubConnection.stop().then(() => console.log("NotificationHub connection stopped."));
    }
  }

  private addReceiveNotificationListener(): void {
    this.hubConnection.on('ReceiveNotification', (notification: Notification) => {
      const currentNotifications = this.notificationsSubject.getValue();
      this.notificationsSubject.next([notification, ...currentNotifications]);
      
      this.unreadCountSubject.next(this.unreadCountSubject.getValue() + 1);
    
      this.snackBar.open(notification.message, 'Đóng', {
        duration: 7000,
        horizontalPosition: 'right',
        verticalPosition: 'bottom'
      });
    });
  }

  private loadInitialNotifications(): void {
    const token = localStorage.getItem('jwtToken');
    console.log('[DEBUG] Token retrieved from localStorage:', token); 
    if (!token) {
      return;
    }

    const headers = new HttpHeaders({ 'Authorization': `Bearer ${token}` });

    this.http.get<{ items: Notification[], unreadCount: number }>(this.apiUrl, { headers: headers })
      .subscribe({
        next: (response) => {
          this.notificationsSubject.next(response.items);
          this.unreadCountSubject.next(response.unreadCount);
        },
        error: (err) => {
          console.error("Lỗi khi tải danh sách thông báo:", err);
        }
      });
  }

  markAsRead(id: number): Observable<any> {
    const token = localStorage.getItem('jwtToken');
    const headers = new HttpHeaders({ 'Authorization': `Bearer ${token}` });

    // Cập nhật giao diện ngay lập tức cho mượt
    const currentNotifications = this.notificationsSubject.getValue();
    const notification = currentNotifications.find(n => n.id === id);
    if (notification && !notification.isRead) {
      notification.isRead = true;
      this.notificationsSubject.next([...currentNotifications]);
      
      // Giảm số lượng chưa đọc, đảm bảo không bị âm
      const currentCount = this.unreadCountSubject.getValue();
      this.unreadCountSubject.next(Math.max(0, currentCount - 1));
    }

    // Gửi request lên server
    return this.http.post(`${this.apiUrl}/mark-as-read/${id}`, {}, { headers: headers });
  }

  markAllAsRead(): void {
    const token = localStorage.getItem('jwtToken');
    const headers = new HttpHeaders({ 'Authorization': `Bearer ${token}` });

    // Cập nhật giao diện ngay lập tức
    const updatedNotifications = this.notificationsSubject.getValue().map(n => ({ ...n, isRead: true }));
    this.notificationsSubject.next(updatedNotifications);
    this.unreadCountSubject.next(0);

    // Gửi request lên server
    this.http.post(`${this.apiUrl}/mark-all-as-read`, {}, { headers: headers }).subscribe();
  }
}
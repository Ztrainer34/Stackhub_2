"use client";

import { useState } from "react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Bell, Check, CheckCheck } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import {
  useNotifications,
  useMarkNotificationAsRead,
  useMarkAllNotificationsAsRead,
} from "@/lib/hooks/useNotifications";
import type { Notification } from "@/lib/notifications";

// Where a notification links to when clicked. Actor-based notifications
// (star, comment, follow, and later fork) link to the actor's profile.
function notificationHref(n: Notification): string | null {
  switch (n.type) {
    case "post_star":
    case "post_comment":
    case "follow":
    case "post_fork":
      return n.actor_username ? `/${n.actor_username}` : null;
    // Company pages: requests are accepted in Settings (person side on the
    // Profile tab, company side on the Company tab); tool owners accept a
    // company link on the tool page.
    case "company_member_request":
    case "company_member_accepted":
    case "company_tool_request":
    case "company_tool_accepted":
      // To a tool page's owners the entity is the tool; to a company's
      // managers or a person it is the company.
      return n.entity_type === "tool" ? `/tool/${n.entity_id}` : "/settings#company";
    case "company_verified":
    case "company_rejected":
      return "/settings";
    default:
      return null;
  }
}

export default function NotificationsList() {
  const [page, setPage] = useState(1);
  
  const { data, isLoading } = useNotifications(page);
  const markAsReadMutation = useMarkNotificationAsRead();
  const markAllAsReadMutation = useMarkAllNotificationsAsRead();

  // Accumulate notifications across pages
  const notifications = data?.notifications || [];
  const unreadCount = data?.unread_count || 0;
  const hasMore = notifications.length === 20;

  const markAsRead = (notificationId: string) => {
    console.log("markAsRead called with:", notificationId);
    markAsReadMutation.mutate(notificationId);
  };

  const markAllAsRead = () => {
    console.log("markAllAsRead called");
    markAllAsReadMutation.mutate();
  };

  const loadMore = () => {
    setPage(prev => prev + 1);
  };

  const getNotificationIcon = (type: string) => {
    switch (type) {
      case "follow":
        return "👤";
      case "post_star":
        return "⭐";
      case "post_comment":
        return "💬";
      case "tool_approved":
        return "🔧";
      case "tool_rejected":
        return "🚫";
      case "company_member_request":
      case "company_tool_request":
        return "🏢";
      case "company_member_accepted":
      case "company_tool_accepted":
      case "company_verified":
        return "✅";
      case "company_rejected":
        return "🚫";
      default:
        return "🔔";
    }
  };

  if (isLoading && page === 1) {
    return (
      <div className="space-y-4">
        {[...Array(5)].map((_, i) => (
          <Card key={i} className="animate-pulse">
            <CardContent className="p-4">
              <div className="flex items-start space-x-3">
                <div className="w-8 h-8 bg-gray-200 rounded-full"></div>
                <div className="flex-1 space-y-2">
                  <div className="h-4 bg-gray-200 rounded w-3/4"></div>
                  <div className="h-3 bg-gray-200 rounded w-1/2"></div>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {unreadCount > 0 && (
        <div className="flex items-center justify-between bg-blue-50 border border-blue-200 rounded-lg p-4">
          <div className="flex items-center space-x-2">
            <Bell className="h-5 w-5 text-blue-600" />
            <span className="text-blue-800 font-medium">
              You have {unreadCount} unread notification{unreadCount !== 1 ? "s" : ""}
            </span>
          </div>
          <Button
            onClick={markAllAsRead}
            variant="outline"
            size="sm"
            className="border-blue-300 text-blue-700 hover:bg-blue-100"
          >
            <CheckCheck className="h-4 w-4 mr-2" />
            Mark all read
          </Button>
        </div>
      )}

      {notifications.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center">
            <Bell className="h-12 w-12 text-gray-400 mx-auto mb-4" />
            <h3 className="text-lg font-medium text-gray-900 mb-2">No notifications yet</h3>
            <p className="text-gray-500">
              When someone follows you, stars your posts, or comments on them, you&apos;ll see notifications here.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="space-y-3">
            {notifications.map((notification) => {
              const href = notificationHref(notification);
              const card = (
                <Card
                  className={`cursor-pointer transition-colors hover:bg-gray-50 ${
                    !notification.is_read ? "border-blue-200 bg-blue-50/30" : ""
                  }`}
                  onClick={() => !notification.is_read && markAsRead(notification.id)}
                >
                  <CardContent className="p-4">
                    <div className="flex items-start space-x-3">
                      <div className="text-2xl">{getNotificationIcon(notification.type)}</div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between">
                          <div className="flex-1">
                            <p className="text-sm font-medium text-gray-900">
                              {notification.title}
                            </p>
                            <p className="text-sm text-gray-600 mt-1">
                              {notification.message}
                            </p>
                            <p className="text-xs text-gray-500 mt-2">
                              {formatDistanceToNow(new Date(notification.created_at), { addSuffix: true })}
                            </p>
                          </div>
                          <div className="flex items-center space-x-2 ml-4">
                            {!notification.is_read && (
                              <Badge variant="secondary" className="bg-blue-100 text-blue-800">
                                New
                              </Badge>
                            )}
                            {notification.is_read && (
                              <Check className="h-4 w-4 text-green-600" />
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );

              return href ? (
                <Link key={notification.id} href={href} className="block">
                  {card}
                </Link>
              ) : (
                <div key={notification.id}>{card}</div>
              );
            })}
          </div>

          {hasMore && (
            <div className="text-center pt-4">
              <Button
                onClick={loadMore}
                variant="outline"
                disabled={isLoading}
              >
                {isLoading ? "Loading..." : "Load more"}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
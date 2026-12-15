/**
 * Schema mong đợi của các bảng xã hội (migration 20261215090000000_social-foundation, B2).
 * Giá trị lấy từ catalog PostgreSQL thực tế sau khi migrate (pg_get_constraintdef / pg_indexes).
 */
import type { SchemaSpec } from '../schemaCheck.ts';

export const SOCIAL_TABLES = ['friend_requests', 'friendships', 'user_blocks', 'notifications', 'user_presence'] as const;

export const SOCIAL_SCHEMA: SchemaSpec = {
  "friend_requests": {
    "columns": {
      "id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "sender_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "receiver_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "pair_key": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "status": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "created_at": {
        "type": "bigint",
        "nullable": false,
        "default": null
      },
      "updated_at": {
        "type": "bigint",
        "nullable": false,
        "default": null
      }
    },
    "constraints": {
      "friend_requests_status_check": {
        "type": "c",
        "definition": "CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'declined'::text, 'cancelled'::text])))"
      },
      "friend_requests_not_self": {
        "type": "c",
        "definition": "CHECK ((sender_id <> receiver_id))"
      },
      "friend_requests_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (id)"
      },
      "friend_requests_sender_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE"
      },
      "friend_requests_receiver_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE"
      }
    },
    "indexes": {
      "friend_requests_pkey": "CREATE UNIQUE INDEX friend_requests_pkey ON friend_requests USING btree (id)",
      "uq_friend_requests_pending_pair": "CREATE UNIQUE INDEX uq_friend_requests_pending_pair ON friend_requests USING btree (pair_key) WHERE (status = 'pending'::text)",
      "idx_friend_requests_receiver": "CREATE INDEX idx_friend_requests_receiver ON friend_requests USING btree (receiver_id, status)",
      "idx_friend_requests_sender": "CREATE INDEX idx_friend_requests_sender ON friend_requests USING btree (sender_id, status)"
    },
    "triggers": []
  },
  "friendships": {
    "columns": {
      "pair_key": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "user_a": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "user_b": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "created_at": {
        "type": "bigint",
        "nullable": false,
        "default": null
      }
    },
    "constraints": {
      "friendships_order_check": {
        "type": "c",
        "definition": "CHECK ((user_a < user_b))"
      },
      "friendships_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (pair_key)"
      },
      "friendships_user_a_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (user_a) REFERENCES users(id) ON DELETE CASCADE"
      },
      "friendships_user_b_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (user_b) REFERENCES users(id) ON DELETE CASCADE"
      }
    },
    "indexes": {
      "friendships_pkey": "CREATE UNIQUE INDEX friendships_pkey ON friendships USING btree (pair_key)",
      "idx_friendships_user_a": "CREATE INDEX idx_friendships_user_a ON friendships USING btree (user_a)",
      "idx_friendships_user_b": "CREATE INDEX idx_friendships_user_b ON friendships USING btree (user_b)"
    },
    "triggers": []
  },
  "user_blocks": {
    "columns": {
      "blocker_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "blocked_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "created_at": {
        "type": "bigint",
        "nullable": false,
        "default": null
      }
    },
    "constraints": {
      "user_blocks_not_self": {
        "type": "c",
        "definition": "CHECK ((blocker_id <> blocked_id))"
      },
      "user_blocks_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (blocker_id, blocked_id)"
      },
      "user_blocks_blocker_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (blocker_id) REFERENCES users(id) ON DELETE CASCADE"
      },
      "user_blocks_blocked_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (blocked_id) REFERENCES users(id) ON DELETE CASCADE"
      }
    },
    "indexes": {
      "user_blocks_pkey": "CREATE UNIQUE INDEX user_blocks_pkey ON user_blocks USING btree (blocker_id, blocked_id)",
      "idx_user_blocks_blocked": "CREATE INDEX idx_user_blocks_blocked ON user_blocks USING btree (blocked_id)"
    },
    "triggers": []
  },
  "notifications": {
    "columns": {
      "id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "recipient_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "dedupe_key": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "actor_id": {
        "type": "text",
        "nullable": true,
        "default": null
      },
      "actor_name": {
        "type": "text",
        "nullable": true,
        "default": null
      },
      "type": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "title": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "body": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "tone": {
        "type": "text",
        "nullable": false,
        "default": "'info'::text"
      },
      "target_kind": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "target_id": {
        "type": "text",
        "nullable": true,
        "default": null
      },
      "partner_id": {
        "type": "text",
        "nullable": true,
        "default": null
      },
      "is_read": {
        "type": "boolean",
        "nullable": false,
        "default": "false"
      },
      "created_at": {
        "type": "bigint",
        "nullable": false,
        "default": null
      }
    },
    "constraints": {
      "notifications_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (id)"
      },
      "notifications_recipient_dedupe_key": {
        "type": "u",
        "definition": "UNIQUE (recipient_id, dedupe_key)"
      },
      "notifications_recipient_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE"
      }
    },
    "indexes": {
      "notifications_pkey": "CREATE UNIQUE INDEX notifications_pkey ON notifications USING btree (id)",
      "notifications_recipient_dedupe_key": "CREATE UNIQUE INDEX notifications_recipient_dedupe_key ON notifications USING btree (recipient_id, dedupe_key)",
      "idx_notifications_recipient_created": "CREATE INDEX idx_notifications_recipient_created ON notifications USING btree (recipient_id, created_at DESC)"
    },
    "triggers": []
  },
  "user_presence": {
    "columns": {
      "user_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "status": {
        "type": "text",
        "nullable": false,
        "default": "'online'::text"
      },
      "last_seen_at": {
        "type": "bigint",
        "nullable": false,
        "default": null
      },
      "updated_at": {
        "type": "bigint",
        "nullable": false,
        "default": null
      }
    },
    "constraints": {
      "user_presence_status_check": {
        "type": "c",
        "definition": "CHECK ((status = ANY (ARRAY['offline'::text, 'online'::text, 'ready_for_chat'::text, 'busy'::text])))"
      },
      "user_presence_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (user_id)"
      },
      "user_presence_user_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE"
      }
    },
    "indexes": {
      "user_presence_pkey": "CREATE UNIQUE INDEX user_presence_pkey ON user_presence USING btree (user_id)"
    },
    "triggers": []
  }
}
;

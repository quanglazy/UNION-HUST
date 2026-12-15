/**
 * Schema mong đợi của các bảng Bảng tin / ảnh / ẩn gợi ý (migration 20261216090000000_feed-and-media, B3.2).
 * Giá trị lấy từ catalog PostgreSQL thực tế sau khi migrate (pg_get_constraintdef / pg_indexes).
 */
import type { SchemaSpec } from '../schemaCheck.ts';

export const MEDIA_TABLES = ["feed_posts","feed_comments","feed_interests","hidden_suggestions","user_photos","user_media_prefs","deleted_photo_keys"] as const;

export const MEDIA_SCHEMA: SchemaSpec = {
  "feed_posts": {
    "columns": {
      "id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "author_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "content": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "tag": {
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
        "nullable": true,
        "default": null
      },
      "is_edited": {
        "type": "boolean",
        "nullable": false,
        "default": "false"
      }
    },
    "constraints": {
      "feed_posts_content_length": {
        "type": "c",
        "definition": "CHECK (((char_length(content) >= 1) AND (char_length(content) <= 500)))"
      },
      "feed_posts_tag_length": {
        "type": "c",
        "definition": "CHECK (((char_length(tag) >= 1) AND (char_length(tag) <= 40)))"
      },
      "feed_posts_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (id)"
      },
      "feed_posts_author_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE"
      }
    },
    "indexes": {
      "feed_posts_pkey": "CREATE UNIQUE INDEX feed_posts_pkey ON feed_posts USING btree (id)",
      "idx_feed_posts_created": "CREATE INDEX idx_feed_posts_created ON feed_posts USING btree (created_at DESC)",
      "idx_feed_posts_author": "CREATE INDEX idx_feed_posts_author ON feed_posts USING btree (author_id, created_at DESC)"
    },
    "triggers": []
  },
  "feed_comments": {
    "columns": {
      "id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "post_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "author_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "text": {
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
      "feed_comments_text_length": {
        "type": "c",
        "definition": "CHECK (((char_length(text) >= 1) AND (char_length(text) <= 280)))"
      },
      "feed_comments_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (id)"
      },
      "feed_comments_post_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (post_id) REFERENCES feed_posts(id) ON DELETE CASCADE"
      },
      "feed_comments_author_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE"
      }
    },
    "indexes": {
      "feed_comments_pkey": "CREATE UNIQUE INDEX feed_comments_pkey ON feed_comments USING btree (id)",
      "idx_feed_comments_post": "CREATE INDEX idx_feed_comments_post ON feed_comments USING btree (post_id, created_at)",
      "idx_feed_comments_author": "CREATE INDEX idx_feed_comments_author ON feed_comments USING btree (author_id)"
    },
    "triggers": []
  },
  "feed_interests": {
    "columns": {
      "post_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "user_id": {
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
      "feed_interests_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (post_id, user_id)"
      },
      "feed_interests_post_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (post_id) REFERENCES feed_posts(id) ON DELETE CASCADE"
      },
      "feed_interests_user_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE"
      }
    },
    "indexes": {
      "feed_interests_pkey": "CREATE UNIQUE INDEX feed_interests_pkey ON feed_interests USING btree (post_id, user_id)",
      "idx_feed_interests_user": "CREATE INDEX idx_feed_interests_user ON feed_interests USING btree (user_id)"
    },
    "triggers": []
  },
  "hidden_suggestions": {
    "columns": {
      "user_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "hidden_user_id": {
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
      "hidden_suggestions_not_self": {
        "type": "c",
        "definition": "CHECK ((user_id <> hidden_user_id))"
      },
      "hidden_suggestions_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (user_id, hidden_user_id)"
      },
      "hidden_suggestions_user_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE"
      },
      "hidden_suggestions_hidden_user_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (hidden_user_id) REFERENCES users(id) ON DELETE CASCADE"
      }
    },
    "indexes": {
      "hidden_suggestions_pkey": "CREATE UNIQUE INDEX hidden_suggestions_pkey ON hidden_suggestions USING btree (user_id, hidden_user_id)"
    },
    "triggers": []
  },
  "user_photos": {
    "columns": {
      "id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "user_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "role": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "mime_type": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "size_bytes": {
        "type": "integer",
        "nullable": false,
        "default": null
      },
      "data": {
        "type": "bytea",
        "nullable": false,
        "default": null
      },
      "file_name": {
        "type": "text",
        "nullable": false,
        "default": "''::text"
      },
      "sort_order": {
        "type": "integer",
        "nullable": false,
        "default": "0"
      },
      "client_key": {
        "type": "text",
        "nullable": true,
        "default": null
      },
      "created_at": {
        "type": "bigint",
        "nullable": false,
        "default": null
      }
    },
    "constraints": {
      "user_photos_role_check": {
        "type": "c",
        "definition": "CHECK ((role = ANY (ARRAY['avatar'::text, 'gallery'::text])))"
      },
      "user_photos_mime_check": {
        "type": "c",
        "definition": "CHECK ((mime_type = ANY (ARRAY['image/jpeg'::text, 'image/png'::text, 'image/webp'::text])))"
      },
      "user_photos_size_check": {
        "type": "c",
        "definition": "CHECK (((size_bytes > 0) AND (size_bytes <= 1048576)))"
      },
      "user_photos_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (id)"
      },
      "user_photos_user_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE"
      }
    },
    "indexes": {
      "user_photos_pkey": "CREATE UNIQUE INDEX user_photos_pkey ON user_photos USING btree (id)",
      "idx_user_photos_owner": "CREATE INDEX idx_user_photos_owner ON user_photos USING btree (user_id, role, sort_order, created_at)",
      "idx_user_photos_client_key": "CREATE UNIQUE INDEX idx_user_photos_client_key ON user_photos USING btree (user_id, client_key) WHERE (client_key IS NOT NULL)"
    },
    "triggers": []
  },
  "user_media_prefs": {
    "columns": {
      "user_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "show_gallery_public": {
        "type": "boolean",
        "nullable": false,
        "default": "true"
      }
    },
    "constraints": {
      "user_media_prefs_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (user_id)"
      },
      "user_media_prefs_user_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE"
      }
    },
    "indexes": {
      "user_media_prefs_pkey": "CREATE UNIQUE INDEX user_media_prefs_pkey ON user_media_prefs USING btree (user_id)"
    },
    "triggers": []
  },
  "deleted_photo_keys": {
    "columns": {
      "user_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "client_key": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "deleted_at": {
        "type": "bigint",
        "nullable": false,
        "default": null
      }
    },
    "constraints": {
      "deleted_photo_keys_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (user_id, client_key)"
      },
      "deleted_photo_keys_user_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE"
      }
    },
    "indexes": {
      "deleted_photo_keys_pkey": "CREATE UNIQUE INDEX deleted_photo_keys_pkey ON deleted_photo_keys USING btree (user_id, client_key)"
    },
    "triggers": []
  }
};

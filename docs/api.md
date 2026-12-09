# Back-office catalog API

All routes below are under `/admin` and require a valid JWT for an `ADMIN`.
`STAFF` receives `403 FORBIDDEN`. The cinema is always taken from the
authenticated user; tenant IDs in request bodies are rejected as unknown
fields. Responses use `{ "data": ..., "meta": ... }`; list metadata includes
`page`, `pageSize`, `total`, and `totalPages`. Default pagination is page 1,
25 results; `pageSize` must be 1-100. Money is returned as a two-decimal
string, and timestamps are UTC ISO 8601.

Lists support `q` where useful and `sort=field:asc|desc`; unsupported sort
fields return `400 VALIDATION_ERROR`. Event filters are `status`, `visibility`,
`typeId`, `from`, and `to`. Show filters are `eventId`, `auditoriumId`,
`status`, `from`, and `to`.

## Event types

### `GET /admin/event-types`

Request: `GET /admin/event-types?page=1&pageSize=25&sort=name:asc`

Response:

```json
{
  "data": [
    {
      "id": "10000000-0000-4000-8000-000000000001",
      "name": "Movies",
      "isActive": true,
      "createdAt": "2026-12-01T10:00:00.000Z",
      "updatedAt": "2026-12-01T10:00:00.000Z"
    }
  ],
  "meta": { "page": 1, "pageSize": 25, "total": 1, "totalPages": 1 }
}
```

### `POST /admin/event-types`

Request:

```json
{ "name": "Premieres" }
```

Response (`201`):

```json
{
  "data": {
    "id": "10000000-0000-4000-8000-000000000004",
    "name": "Premieres",
    "isActive": true,
    "createdAt": "2026-12-01T10:00:00.000Z",
    "updatedAt": "2026-12-01T10:00:00.000Z"
  },
  "meta": {}
}
```

### `PATCH /admin/event-types/{id}`

Request:

```json
{ "name": "Special Screenings", "isActive": true }
```

Response (`200`):

```json
{
  "data": {
    "id": "10000000-0000-4000-8000-000000000006",
    "name": "Special Screenings",
    "isActive": true,
    "createdAt": "2026-12-01T10:00:00.000Z",
    "updatedAt": "2026-12-01T10:05:00.000Z"
  },
  "meta": {}
}
```

## Seat categories

### `GET /admin/seat-categories`

Request: `GET /admin/seat-categories?page=1&pageSize=25&sort=code:asc`

Response:

```json
{
  "data": [
    {
      "id": "20000000-0000-4000-8000-000000000001",
      "code": "standard",
      "name": "Standard",
      "createdAt": "2026-12-01T10:00:00.000Z",
      "updatedAt": "2026-12-01T10:00:00.000Z"
    }
  ],
  "meta": { "page": 1, "pageSize": 25, "total": 2, "totalPages": 1 }
}
```

### `POST /admin/seat-categories`

Request:

```json
{ "code": "vip", "name": "VIP" }
```

Response (`201`):

```json
{
  "data": {
    "id": "20000000-0000-4000-8000-000000000002",
    "code": "vip",
    "name": "VIP",
    "createdAt": "2026-12-01T10:00:00.000Z",
    "updatedAt": "2026-12-01T10:00:00.000Z"
  },
  "meta": {}
}
```

### `PATCH /admin/seat-categories/{id}`

Request:

```json
{ "name": "Premium VIP" }
```

Response (`200`):

```json
{
  "data": {
    "id": "20000000-0000-4000-8000-000000000002",
    "code": "vip",
    "name": "Premium VIP",
    "createdAt": "2026-12-01T10:00:00.000Z",
    "updatedAt": "2026-12-01T10:05:00.000Z"
  },
  "meta": {}
}
```

## Auditoriums and seats

### `GET /admin/auditoriums`

Request: `GET /admin/auditoriums?page=1&pageSize=25&sort=name:asc`

Response:

```json
{
  "data": [
    {
      "id": "30000000-0000-4000-8000-000000000001",
      "name": "Main Hall",
      "capacity": 2,
      "layout": { "rows": 1 },
      "defaultSetupMinutes": 10,
      "defaultCleanupMinutes": 15,
      "isActive": true,
      "createdAt": "2026-12-01T10:00:00.000Z",
      "updatedAt": "2026-12-01T10:00:00.000Z"
    }
  ],
  "meta": { "page": 1, "pageSize": 25, "total": 1, "totalPages": 1 }
}
```

### `POST /admin/auditoriums`

Request:

```json
{
  "name": "Main Hall",
  "capacity": 2,
  "layout": { "rows": 1 },
  "defaultSetupMinutes": 10,
  "defaultCleanupMinutes": 15
}
```

Response (`201`):

```json
{
  "data": {
    "id": "30000000-0000-4000-8000-000000000001",
    "name": "Main Hall",
    "capacity": 2,
    "layout": { "rows": 1 },
    "defaultSetupMinutes": 10,
    "defaultCleanupMinutes": 15,
    "isActive": true,
    "createdAt": "2026-12-01T10:00:00.000Z",
    "updatedAt": "2026-12-01T10:00:00.000Z"
  },
  "meta": {}
}
```

### `GET /admin/auditoriums/{id}`

Request: `GET /admin/auditoriums/30000000-0000-4000-8000-000000000001`

Response:

```json
{
  "data": {
    "id": "30000000-0000-4000-8000-000000000001",
    "name": "Main Hall",
    "capacity": 2,
    "layout": { "rows": 1 },
    "defaultSetupMinutes": 10,
    "defaultCleanupMinutes": 15,
    "isActive": true,
    "activeSeatCount": 2,
    "createdAt": "2026-12-01T10:00:00.000Z",
    "updatedAt": "2026-12-01T10:00:00.000Z"
  },
  "meta": {}
}
```

### `PATCH /admin/auditoriums/{id}`

Request:

```json
{ "defaultCleanupMinutes": 20, "isActive": true }
```

Response (`200`):

```json
{
  "data": {
    "id": "30000000-0000-4000-8000-000000000001",
    "name": "Main Hall",
    "capacity": 2,
    "layout": { "rows": 1 },
    "defaultSetupMinutes": 10,
    "defaultCleanupMinutes": 20,
    "isActive": true,
    "activeSeatCount": 2,
    "createdAt": "2026-12-01T10:00:00.000Z",
    "updatedAt": "2026-12-01T10:05:00.000Z"
  },
  "meta": {}
}
```

### `GET /admin/auditoriums/{id}/seats`

Request: `GET /admin/auditoriums/30000000-0000-4000-8000-000000000001/seats?page=1&pageSize=25`

Response:

```json
{
  "data": [
    {
      "id": "40000000-0000-4000-8000-000000000001",
      "auditoriumId": "30000000-0000-4000-8000-000000000001",
      "rowLabel": "A",
      "seatNumber": 1,
      "seatCategoryId": "20000000-0000-4000-8000-000000000001",
      "layoutX": 40,
      "layoutY": 60,
      "isActive": true,
      "seatCategory": {
        "id": "20000000-0000-4000-8000-000000000001",
        "code": "standard",
        "name": "Standard"
      }
    }
  ],
  "meta": { "page": 1, "pageSize": 25, "total": 2, "totalPages": 1 }
}
```

### `PUT /admin/auditoriums/{id}/seats`

Request:

```json
{
  "seats": [
    {
      "rowLabel": "A",
      "seatNumber": 1,
      "seatCategoryId": "20000000-0000-4000-8000-000000000001",
      "layoutX": 40,
      "layoutY": 60,
      "isActive": true
    },
    {
      "rowLabel": "A",
      "seatNumber": 2,
      "seatCategoryId": "20000000-0000-4000-8000-000000000001",
      "layoutX": 60,
      "layoutY": 60,
      "isActive": true
    }
  ]
}
```

Response (`200`):

```json
{
  "data": [
    {
      "id": "40000000-0000-4000-8000-000000000001",
      "auditoriumId": "30000000-0000-4000-8000-000000000001",
      "rowLabel": "A",
      "seatNumber": 1,
      "seatCategoryId": "20000000-0000-4000-8000-000000000001",
      "layoutX": 40,
      "layoutY": 60,
      "isActive": true,
      "seatCategory": {
        "id": "20000000-0000-4000-8000-000000000001",
        "code": "standard",
        "name": "Standard"
      }
    }
  ],
  "meta": { "total": 2 }
}
```

Seat count follows the active seat list: `PUT .../seats` updates auditorium
capacity to the number of submitted active seats. `PATCH capacity` is allowed
only when it matches the current active seat count. Omitted seats are
deactivated, never deleted.

## Events

### `GET /admin/events`

Request: `GET /admin/events?page=1&pageSize=25&status=draft&sort=createdAt:desc`

Response:

```json
{
  "data": [
    {
      "id": "50000000-0000-4000-8000-000000000001",
      "title": "Dune: Part Three",
      "status": "draft",
      "visibility": "public",
      "durationMinutes": 155,
      "eventType": { "id": "10000000-0000-4000-8000-000000000001", "name": "Movies" },
      "prices": []
    }
  ],
  "meta": { "page": 1, "pageSize": 25, "total": 1, "totalPages": 1 }
}
```

### `POST /admin/events`

Request:

```json
{
  "eventTypeId": "10000000-0000-4000-8000-000000000001",
  "title": "Dune: Part Three",
  "description": "Science fiction feature",
  "durationMinutes": 155,
  "runsFrom": "2026-12-05",
  "runsTo": "2026-12-20",
  "visibility": "public",
  "financialModel": "standard",
  "defaultAuditoriumId": "30000000-0000-4000-8000-000000000001",
  "setupBufferMinutes": null,
  "cleanupBufferMinutes": 15,
  "prices": [
    { "seatCategoryId": "20000000-0000-4000-8000-000000000001", "price": "350.00" }
  ]
}
```

Response (`201`):

```json
{
  "data": {
    "id": "50000000-0000-4000-8000-000000000001",
    "title": "Dune: Part Three",
    "status": "draft",
    "visibility": "public",
    "financialModel": "standard",
    "durationMinutes": 155,
    "eventType": { "id": "10000000-0000-4000-8000-000000000001", "name": "Movies" },
    "prices": [
      {
        "seatCategoryId": "20000000-0000-4000-8000-000000000001",
        "price": "350.00",
        "currency": "ETB"
      }
    ]
  },
  "meta": {}
}
```

### `GET /admin/events/{id}`

Request: `GET /admin/events/50000000-0000-4000-8000-000000000001`

Response (`200`):

```json
{
  "data": {
    "id": "50000000-0000-4000-8000-000000000001",
    "eventTypeId": "10000000-0000-4000-8000-000000000001",
    "title": "Dune: Part Three",
    "description": "Science fiction feature",
    "durationMinutes": 155,
    "runsFrom": "2026-12-05T00:00:00.000Z",
    "runsTo": "2026-12-20T00:00:00.000Z",
    "visibility": "public",
    "status": "draft",
    "financialModel": "standard",
    "defaultAuditoriumId": "30000000-0000-4000-8000-000000000001",
    "setupBufferMinutes": null,
    "cleanupBufferMinutes": 15,
    "createdBy": "70000000-0000-4000-8000-000000000001",
    "eventType": { "id": "10000000-0000-4000-8000-000000000001", "name": "Movies" },
    "defaultAuditorium": { "id": "30000000-0000-4000-8000-000000000001", "name": "Main Hall" },
    "prices": [
      {
        "id": "80000000-0000-4000-8000-000000000001",
        "eventId": "50000000-0000-4000-8000-000000000001",
        "seatCategoryId": "20000000-0000-4000-8000-000000000001",
        "price": "350.00",
        "currency": "ETB",
        "isActive": true,
        "seatCategory": { "id": "20000000-0000-4000-8000-000000000001", "code": "standard", "name": "Standard" }
      }
    ],
    "createdAt": "2026-12-01T10:00:00.000Z",
    "updatedAt": "2026-12-01T10:00:00.000Z"
  },
  "meta": {}
}
```

### `PATCH /admin/events/{id}`

Request:

```json
{ "title": "Dune: Part Three - Updated", "cleanupBufferMinutes": 20 }
```

Response (`200`):

```json
{
  "data": {
    "id": "50000000-0000-4000-8000-000000000001",
    "title": "Dune: Part Three - Updated",
    "status": "draft",
    "visibility": "public",
    "financialModel": "standard",
    "durationMinutes": 155,
    "eventType": { "id": "10000000-0000-4000-8000-000000000001", "name": "Movies" },
    "prices": []
  },
  "meta": {}
}
```

### `PUT /admin/events/{id}/prices`

Request:

```json
{
  "prices": [
    { "seatCategoryId": "20000000-0000-4000-8000-000000000001", "price": "350.00" },
    { "seatCategoryId": "20000000-0000-4000-8000-000000000002", "price": "600.00" }
  ]
}
```

Response (`200`):

```json
{
  "data": {
    "id": "50000000-0000-4000-8000-000000000001",
    "title": "Dune: Part Three",
    "status": "draft",
    "visibility": "public",
    "financialModel": "standard",
    "durationMinutes": 155,
    "prices": [
      { "seatCategoryId": "20000000-0000-4000-8000-000000000001", "price": "350.00", "currency": "ETB" },
      { "seatCategoryId": "20000000-0000-4000-8000-000000000002", "price": "600.00", "currency": "ETB" }
    ]
  },
  "meta": {}
}
```

### `POST /admin/events/{id}/publish`

Request: empty JSON body `{}`.

Response (`200`):

```json
{
  "data": {
    "id": "50000000-0000-4000-8000-000000000001",
    "eventTypeId": "10000000-0000-4000-8000-000000000001",
    "status": "published",
    "title": "Dune: Part Three",
    "description": "Science fiction feature",
    "durationMinutes": 155,
    "runsFrom": "2026-12-05T00:00:00.000Z",
    "runsTo": "2026-12-20T00:00:00.000Z",
    "visibility": "public",
    "financialModel": "standard",
    "defaultAuditoriumId": "30000000-0000-4000-8000-000000000001",
    "setupBufferMinutes": null,
    "cleanupBufferMinutes": 15,
    "createdBy": "70000000-0000-4000-8000-000000000001",
    "eventType": { "id": "10000000-0000-4000-8000-000000000001", "name": "Movies" },
    "defaultAuditorium": { "id": "30000000-0000-4000-8000-000000000001", "name": "Main Hall" },
    "prices": [
      {
        "id": "80000000-0000-4000-8000-000000000001",
        "eventId": "50000000-0000-4000-8000-000000000001",
        "seatCategoryId": "20000000-0000-4000-8000-000000000001",
        "price": "350.00",
        "currency": "ETB",
        "isActive": true,
        "seatCategory": { "id": "20000000-0000-4000-8000-000000000001", "code": "standard", "name": "Standard" }
      }
    ],
    "createdAt": "2026-12-01T10:00:00.000Z",
    "updatedAt": "2026-12-01T10:05:00.000Z"
  },
  "meta": {}
}
```

### `POST /admin/events/{id}/unpublish`

Request: empty JSON body `{}`.

Response (`200`):

```json
{
  "data": {
    "id": "50000000-0000-4000-8000-000000000001",
    "eventTypeId": "10000000-0000-4000-8000-000000000001",
    "title": "Dune: Part Three",
    "description": "Science fiction feature",
    "durationMinutes": 155,
    "runsFrom": "2026-12-05T00:00:00.000Z",
    "runsTo": "2026-12-20T00:00:00.000Z",
    "visibility": "public",
    "status": "unpublished",
    "financialModel": "standard",
    "defaultAuditoriumId": "30000000-0000-4000-8000-000000000001",
    "setupBufferMinutes": null,
    "cleanupBufferMinutes": 15,
    "createdBy": "70000000-0000-4000-8000-000000000001",
    "eventType": { "id": "10000000-0000-4000-8000-000000000001", "name": "Movies" },
    "defaultAuditorium": { "id": "30000000-0000-4000-8000-000000000001", "name": "Main Hall" },
    "prices": [
      {
        "id": "80000000-0000-4000-8000-000000000001",
        "eventId": "50000000-0000-4000-8000-000000000001",
        "seatCategoryId": "20000000-0000-4000-8000-000000000001",
        "price": "350.00",
        "currency": "ETB",
        "isActive": true,
        "seatCategory": { "id": "20000000-0000-4000-8000-000000000001", "code": "standard", "name": "Standard" }
      }
    ],
    "createdAt": "2026-12-01T10:00:00.000Z",
    "updatedAt": "2026-12-01T10:05:00.000Z"
  },
  "meta": {}
}
```

Draft events are not published until title, type, positive duration and at
least one price are present. Price replacement deactivates removed price rows
instead of deleting them.

## Shows

### `GET /admin/shows`

Request: `GET /admin/shows?page=1&pageSize=25&status=scheduled&sort=startsAt:asc`

Response:

```json
{
  "data": [
    {
      "id": "60000000-0000-4000-8000-000000000001",
      "event": { "id": "50000000-0000-4000-8000-000000000001", "title": "Dune: Part Three", "eventType": { "id": "10000000-0000-4000-8000-000000000001", "name": "Movies" } },
      "auditorium": { "id": "30000000-0000-4000-8000-000000000001", "name": "Main Hall", "capacity": 2 },
      "startsAt": "2026-12-05T15:30:00.000Z",
      "endsAt": "2026-12-05T18:05:00.000Z",
      "setupMinutes": 10,
      "cleanupMinutes": 15,
      "status": "scheduled",
      "prices": [],
      "seatCounts": { "total": 2, "available": 2, "held": 0, "booked": 0 }
    }
  ],
  "meta": { "page": 1, "pageSize": 25, "total": 1, "totalPages": 1 }
}
```

### `POST /admin/shows`

Request:

```json
{
  "eventId": "50000000-0000-4000-8000-000000000001",
  "auditoriumId": "30000000-0000-4000-8000-000000000001",
  "startsAt": "2026-12-05T15:30:00.000Z",
  "endsAt": "2026-12-05T18:05:00.000Z",
  "setupMinutes": null,
  "cleanupMinutes": null,
  "prices": null
}
```

Response (`201`):

```json
{
  "data": {
    "id": "60000000-0000-4000-8000-000000000001",
    "eventId": "50000000-0000-4000-8000-000000000001",
    "auditoriumId": "30000000-0000-4000-8000-000000000001",
    "startsAt": "2026-12-05T15:30:00.000Z",
    "endsAt": "2026-12-05T18:05:00.000Z",
    "setupMinutes": 10,
    "cleanupMinutes": 15,
    "occupiedFrom": "2026-12-05T15:20:00.000Z",
    "occupiedTo": "2026-12-05T18:20:00.000Z",
    "status": "scheduled",
    "createdBy": "70000000-0000-4000-8000-000000000001",
    "event": { "id": "50000000-0000-4000-8000-000000000001", "title": "Dune: Part Three", "eventType": { "id": "10000000-0000-4000-8000-000000000001", "name": "Movies" } },
    "auditorium": { "id": "30000000-0000-4000-8000-000000000001", "name": "Main Hall", "capacity": 2 },
    "prices": [
      {
        "id": "90000000-0000-4000-8000-000000000001",
        "showId": "60000000-0000-4000-8000-000000000001",
        "seatCategoryId": "20000000-0000-4000-8000-000000000001",
        "price": "350.00",
        "currency": "ETB",
        "isActive": true,
        "seatCategory": { "id": "20000000-0000-4000-8000-000000000001", "code": "standard", "name": "Standard" }
      }
    ],
    "seatCounts": { "total": 2, "available": 2, "held": 0, "booked": 0 }
  },
  "meta": {}
}
```

The show and its prices/inventory are created in a single transaction.

### `GET /admin/shows/{id}`

Request: `GET /admin/shows/60000000-0000-4000-8000-000000000001`

Response (`200`):

```json
{
  "data": {
    "id": "60000000-0000-4000-8000-000000000001",
    "eventId": "50000000-0000-4000-8000-000000000001",
    "auditoriumId": "30000000-0000-4000-8000-000000000001",
    "startsAt": "2026-12-05T15:30:00.000Z",
    "endsAt": "2026-12-05T18:05:00.000Z",
    "setupMinutes": 10,
    "cleanupMinutes": 15,
    "occupiedFrom": "2026-12-05T15:20:00.000Z",
    "occupiedTo": "2026-12-05T18:20:00.000Z",
    "status": "scheduled",
    "createdBy": "70000000-0000-4000-8000-000000000001",
    "event": { "id": "50000000-0000-4000-8000-000000000001", "title": "Dune: Part Three", "eventType": { "id": "10000000-0000-4000-8000-000000000001", "name": "Movies" } },
    "auditorium": { "id": "30000000-0000-4000-8000-000000000001", "name": "Main Hall", "capacity": 2 },
    "prices": [],
    "seatCounts": { "total": 2, "available": 2, "held": 0, "booked": 0 }
  },
  "meta": {}
}
```

### `PATCH /admin/shows/{id}`

Request:

```json
{ "setupMinutes": 5, "cleanupMinutes": 20 }
```

Response (`200`):

```json
{
  "data": {
    "id": "60000000-0000-4000-8000-000000000001",
    "eventId": "50000000-0000-4000-8000-000000000001",
    "auditoriumId": "30000000-0000-4000-8000-000000000001",
    "startsAt": "2026-12-05T15:30:00.000Z",
    "endsAt": "2026-12-05T18:05:00.000Z",
    "setupMinutes": 5,
    "cleanupMinutes": 20,
    "occupiedFrom": "2026-12-05T15:25:00.000Z",
    "occupiedTo": "2026-12-05T18:25:00.000Z",
    "status": "scheduled",
    "createdBy": "70000000-0000-4000-8000-000000000001",
    "event": { "id": "50000000-0000-4000-8000-000000000001", "title": "Dune: Part Three", "eventType": { "id": "10000000-0000-4000-8000-000000000001", "name": "Movies" } },
    "auditorium": { "id": "30000000-0000-4000-8000-000000000001", "name": "Main Hall", "capacity": 2 },
    "prices": [],
    "seatCounts": { "total": 2, "available": 2, "held": 0, "booked": 0 }
  },
  "meta": {}
}
```
`startsAt`, `endsAt`, `eventId`, and `auditoriumId` are not accepted by this
route; schedule changes are out of scope.

### `PUT /admin/shows/{id}/prices`

Request:

```json
{
  "prices": [
    { "seatCategoryId": "20000000-0000-4000-8000-000000000001", "price": "375.00" }
  ]
}
```

Response (`200`):

```json
{
  "data": {
    "id": "60000000-0000-4000-8000-000000000001",
    "eventId": "50000000-0000-4000-8000-000000000001",
    "auditoriumId": "30000000-0000-4000-8000-000000000001",
    "startsAt": "2026-12-05T15:30:00.000Z",
    "endsAt": "2026-12-05T18:05:00.000Z",
    "setupMinutes": 10,
    "cleanupMinutes": 15,
    "occupiedFrom": "2026-12-05T15:20:00.000Z",
    "occupiedTo": "2026-12-05T18:20:00.000Z",
    "status": "scheduled",
    "createdBy": "70000000-0000-4000-8000-000000000001",
    "event": { "id": "50000000-0000-4000-8000-000000000001", "title": "Dune: Part Three", "eventType": { "id": "10000000-0000-4000-8000-000000000001", "name": "Movies" } },
    "auditorium": { "id": "30000000-0000-4000-8000-000000000001", "name": "Main Hall", "capacity": 2 },
    "prices": [
      {
        "id": "90000000-0000-4000-8000-000000000001",
        "showId": "60000000-0000-4000-8000-000000000001",
        "seatCategoryId": "20000000-0000-4000-8000-000000000001",
        "price": "375.00",
        "currency": "ETB",
        "isActive": true,
        "seatCategory": { "id": "20000000-0000-4000-8000-000000000001", "code": "standard", "name": "Standard" }
      }
    ],
    "seatCounts": { "total": 2, "available": 2, "held": 0, "booked": 0 }
  },
  "meta": {}
}
```

The database maintains occupied time as `startsAt - setupMinutes` through
`endsAt + cleanupMinutes`. A conflict in the same auditorium returns
`409 SHOW_OVERLAP` with the conflicting show ID in `error.details`; other
auditoriums may overlap.

## Error example

```json
{
  "error": {
    "code": "SHOW_OVERLAP",
    "message": "The auditorium is already occupied during this show, including setup and cleanup buffers.",
    "details": [{ "showId": "60000000-0000-4000-8000-000000000001" }],
    "requestId": "req_4bbac4c04eaa4c539fac7f054e2de423"
  }
}
```

## Public catalog API

These read-only routes require no authentication or cookies. Public events are
visible only when `status = published` and `visibility = public`; draft,
unpublished, cancelled, and invitation-only events are hidden with
`404 NOT_FOUND` on detail, show, and seat-map requests. Event-list `from` and
`to` dates filter future scheduled show times in the cinema's timezone.
The cinema is selected by `DEFAULT_CINEMA_ID` (the seeded default cinema ID
unless configured otherwise); clients cannot select a tenant.
Buffers, reservation IDs, holder identity, and hold-expiry values are never
returned. List pagination uses `page` (default 1) and `pageSize` (default 25,
maximum 100). Event sorting supports `title` and `nextShowAt`; the default is
`nextShowAt:asc`. Public endpoints are limited to 120 requests per minute per
IP by default; `PUBLIC_RATE_LIMIT` configures the limit.

### `GET /public/cinema`

Response:

```json
{
  "data": {
    "name": "Cinema",
    "address": "Addis Ababa",
    "phone": "+251911223344",
    "email": "info@example.com",
    "timezone": "Africa/Addis_Ababa"
  },
  "meta": {}
}
```

### `GET /public/event-types`

Response:

```json
{
  "data": [
    { "id": "10000000-0000-4000-8000-000000000001", "name": "Movies" }
  ],
  "meta": {}
}
```

### `GET /public/events`

Example request:
`GET /public/events?typeId=10000000-0000-4000-8000-000000000001&q=dune&from=2026-12-05&to=2026-12-12&sort=nextShowAt:asc&page=1&pageSize=25`

Response:

```json
{
  "data": [
    {
      "id": "50000000-0000-4000-8000-000000000001",
      "title": "Dune: Part Three",
      "type": { "id": "10000000-0000-4000-8000-000000000001", "name": "Movies" },
      "durationMinutes": 155,
      "posterUrl": null,
      "nextShowAt": "2026-12-05T15:30:00.000Z",
      "fromPrice": "350.00"
    }
  ],
  "meta": { "page": 1, "pageSize": 25, "total": 1, "totalPages": 1 }
}
```

### `GET /public/events/{eventId}`

Response:

```json
{
  "data": {
    "id": "50000000-0000-4000-8000-000000000001",
    "title": "Dune: Part Three",
    "type": { "id": "10000000-0000-4000-8000-000000000001", "name": "Movies" },
    "description": "A science-fiction feature.",
    "durationMinutes": 155,
    "posterUrl": null,
    "prices": [
      {
        "seatCategory": { "id": "20000000-0000-4000-8000-000000000001", "code": "standard", "name": "Standard" },
        "price": "350.00",
        "currency": "ETB"
      }
    ]
  },
  "meta": {}
}
```

### `GET /public/events/{eventId}/shows`

Only future shows with `status = scheduled` are returned.

Response:

```json
{
  "data": [
    {
      "id": "60000000-0000-4000-8000-000000000001",
      "startsAt": "2026-12-05T15:30:00.000Z",
      "endsAt": "2026-12-05T18:05:00.000Z",
      "auditorium": { "id": "30000000-0000-4000-8000-000000000001", "name": "Main Hall" }
    }
  ],
  "meta": { "page": 1, "pageSize": 25, "total": 1, "totalPages": 1 }
}
```

### `GET /public/shows/{showId}`

Response:

```json
{
  "data": {
    "id": "60000000-0000-4000-8000-000000000001",
    "startsAt": "2026-12-05T15:30:00.000Z",
    "endsAt": "2026-12-05T18:05:00.000Z",
    "auditorium": { "name": "Main Hall" },
    "prices": [
      {
        "seatCategory": { "id": "20000000-0000-4000-8000-000000000001", "code": "standard", "name": "Standard" },
        "price": "350.00",
        "currency": "ETB"
      }
    ],
    "availability": { "available": 40, "held": 2, "booked": 3 }
  },
  "meta": {}
}
```

### `GET /public/shows/{showId}/seats`

Returns active seats only. An expired `held` seat is represented as
`available`; a `held` row with no expiry remains held. The response is marked
`Cache-Control: no-store`.

Response:

```json
{
  "data": {
    "showId": "60000000-0000-4000-8000-000000000001",
    "currency": "ETB",
    "layout": { "rows": 12, "viewBox": [0, 0, 1200, 800] },
    "seats": [
      {
        "seatId": "b1f20000-0000-4000-8000-000000000001",
        "rowLabel": "A",
        "seatNumber": 1,
        "categoryCode": "standard",
        "price": "350.00",
        "state": "available",
        "layoutX": 40,
        "layoutY": 60
      }
    ],
    "asOf": "2026-12-03T00:00:00.000Z"
  },
  "meta": {}
}
```

Feature: Rooms of an organization

  A room of an organization is only for that organization's members with the role member in Sprintdeck: to anyone
  else it does not exist (docs/plan-wielodostepnosc.md, step 5). The people and the Acme room come from
  `npm run qa:organizations` (QA_* variables); each scenario calls the database functions on the local stack as one
  of them, as the pages do.

  Background:
    Given the client sets header "apikey" to "${QA_SUPABASE_KEY}"

  Scenario: A member creates a room of their organization
    Given the client uses bearer token "${QA_ACME_TOKEN}"
    When the client sends POST "/rest/v1/rpc/create_room" with:
      """
      {"p_title": "Refinement ${UNIQUE}", "p_display_name": "Ada", "p_deck": "fibonacci", "p_organization": "acme"}
      """
    Then the response status is 200
    And the response field "organization" is "acme"
    And the response field "slug" exists

  Scenario: A member sees a room of their organization
    Given the client uses bearer token "${QA_ACME_TOKEN}"
    When the client sends POST "/rest/v1/rpc/get_room_preview" with:
      """
      {"p_slug": "${QA_ACME_ROOM}"}
      """
    Then the response status is 200
    And the response field "organization" is "acme"
    And the response field "title" is "Acme planning"

  Scenario: A member of another organization cannot see or join the room
    Given the client uses bearer token "${QA_GLOBEX_TOKEN}"
    When the client sends POST "/rest/v1/rpc/get_room_preview" with:
      """
      {"p_slug": "${QA_ACME_ROOM}"}
      """
    Then the response status is 200
    And the response body contains "null"
    When the client sends POST "/rest/v1/rpc/join_room" with:
      """
      {"p_slug": "${QA_ACME_ROOM}", "p_display_name": "Gus"}
      """
    Then the response field "message" is "room_not_found"

  Scenario: A person of the organization without the role member cannot join the room
    Given the client uses bearer token "${QA_VIEWER_TOKEN}"
    When the client sends POST "/rest/v1/rpc/join_room" with:
      """
      {"p_slug": "${QA_ACME_ROOM}", "p_display_name": "Val"}
      """
    Then the response field "message" is "room_not_found"

  Scenario: Nobody creates a room for an organization they are not a member of
    Given the client uses bearer token "${QA_GLOBEX_TOKEN}"
    When the client sends POST "/rest/v1/rpc/create_room" with:
      """
      {"p_title": "Not mine ${UNIQUE}", "p_display_name": "Gus", "p_deck": "fibonacci", "p_organization": "acme"}
      """
    Then the response field "message" is "not_in_organization"

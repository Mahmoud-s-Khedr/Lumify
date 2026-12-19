# Lumify SRS

## Login And Registration (AUTH)


| Use Case | Main Actor | Description | Priority |
| --- | --- | --- | --- |
| Login | All | • Users insert their email and password<br>• system check that email and password fields are not empty<br>• system check that email is valid email<br>• system check credentials<br>• show error massages | Mandatory |
| Register | Users | • users insert their name, email, phone and password<br>• system send otp<br>• user verify otp<br>• system create account | Mandatory |
| Forget Password | Users | • System send validation to user<br>• User validate their account<br>• System check user<br>• Show errors<br>• Insert reset password<br>• Insert password again<br>• System check if password is strong<br>• System check if is passwords match<br>• Back to login screen | Mandatory |

## Localisation

| Use Case | Main Actor | Description | Priority |
| --- | --- | --- | --- |
| localisation | System | • App support English and Arabic Language<br>• Default is system<br>• Default is English if system is not supported<br>• More languages in future | Mandatory |

## Profile



| Use Case | Main Actor | Description | Priority |
| --- | --- | --- | --- |
| Show user details | System | • System show user details id, email, phone, name and contact info | Mandatory |
| Edit user details | Users | • Users edit name, phone and contact info | Mandatory |
| Change password | Users | • Users insert old password and new password<br>• System verify old password<br>• System check new password strong level<br>• Show error messages<br>• Reset password success | Mandatory |

## Instructors

| Use Case | Main Actor | Description | Priority |
| --- | --- | --- | --- |
| Add | Admins | • Admins can add an instructor profile to the system<br>• instructor profile includes image, name and a description in MD supported format | Mandatory |
| Update | Admins | • Admins can update all instructor profile details | Mandatory |
| delete | Admins | • Admins can delete an instructor profile<br>• the instructor will be unassigned from courses which include them and if it was the only one the course will has no instructors | Mandatory |
| List | Admins | • Admins can list instructor profiles<br>• instructor profile can be searched by name | Mandatory |

## Courses


| Use Case | Main Actor | Description | Priority |
| --- | --- | --- | --- |
| Add Course | Admin | • Admins insert course details include: title, description, price, outcome, skills, pre request skills, images, and a single demo video, **type (course, corporate training)**<br>• Admins can add a pre request course suggestion from the platform<br>• Admins can assign the course to an instructor or more | Mandatory |
| See available courses | All | • Admins can see all available courses<br>• Users can see courses only without corporate training<br>• Users can search courses, system match courses search query using title, description and skills<br>• courses can be filtered by rate and instructor ID<br>• admins has an extra option by filtering by archive state and acceptance state | Mandatory |
| Update course | Admin | • Admin can edit all course details mentioned in add use case | Mandatory |
| Delete course | Admin | • Admin can delete course permanently if no rounds has started<br>• note that this action is not reversible | Mandatory |
| Archive course | Admin | • Admin can put course in archive and list archived course | Desirable |

## Rounds

| Use Case | Main Actor | Description | Priority |
| --- | --- | --- | --- |
| Open round | Admin | • Admin opens a round in any course<br>• course round include start date, end date, week days include day name and start and end time for each day, number of students and material files or link | Mandatory |
| Update round | Admin | • Admin update all round details if no students is registered<br>• update material and link is free | Mandatory |
| Delete round | Admin | • Admins can delete round if no students is registered | Mandatory |
| List my booked rounds | Users | • Users can list the upcoming rounds<br>• rounds can be filtered by **state (pending, rejected,cancelled ,upcoming, in progress and finished)** | Mandatory |
| Add join link | Admin | • After start date reached users will add round live join link<br>• After start date reached users will add round whatsapp group link | Mandatory |

## Booking

| Use Case | Main Actor | Description | Priority |
| --- | --- | --- | --- |
| Book round | User | • Users book a seat in a round **even it has been started**<br>• Users pay on the platform or upload payment receipt<br>• book request requires user to include phone in the profile settings | Mandatory |
| Corporate apply | Users | • Users can apply for a corporate training<br>• application includes name, company name, email, country, phone, description and REF file | Mandatory |
| Cancel booking | User | • User can cancel course booking<br>• User send request to admins to cancel the booking and return money | Desirable |
| List cancel orders | Admin | • Admins can see cancel orders include user profile, course, round and book request<br>• admins can mark cancel order as a completed and remove student from course | Desirable |
| List booking requests | Admin | • Admin can see booking requests in a round and each booking datetime and payment receipt<br>• admin can approve or reject booking request<br>• Admin can see how many booked numbers and how many empty number<br>• requests can be filtered by **state (pending, accepted, rejected,cancelled)** | Mandatory |
| List corporate bookings | Admins | • Admins can view corporate training requests<br>• admins can update request **state including (pending and resolved)**<br>• requests can be filtered by state | Mandatory |

## Students

| Use Case | Main Actor | Description | Priority |
| --- | --- | --- | --- |
| List students | Admin | • Admin can list all students in system<br>• each student include user info, number of booked courses and rounds | Desirable |
| List round students | Admin | • Admin can list students in a round<br>• each student include its details and round booking request | Desirable |

## Sessions

| Use Case | Main Actor | Description | Priority |
| --- | --- | --- | --- |
| Join session | Users | • Users navigate to join screen after link is available<br>• Users can join whatsapp group from same screen<br>• join screen include some instructions and join button and whatsapp button | Mandatory |
| Create session | Admin | • admins create session after end live meeting<br>• session include date, title, record link | Desirable |
| Delete session | Admin | • admins can delete a session | Desirable |
| Update session | Admin | • admins can update session details | Desirable |
| List round session | All | • Students who are in round and admins will has access on all sessions of the round even after round is end | Mandatory |

## Course Community


| Use Case | Main Actor | Description | Priority |
| --- | --- | --- | --- |
| Send messages | All | • All Students that have participated in any course round can send messages with files and chat with each other and the instructor | OPTIONAL |

## Users Management

| Use Case | Main Actor | Description | Priority |
| --- | --- | --- | --- |
| List users | Admins | • Admins can list all system users<br>• admins can see users courses | Mandatory |
| Course access | Admins | • Admins can give a user an access on a specific course<br>• admins can revoke an access on a course from a user | Mandatory |
